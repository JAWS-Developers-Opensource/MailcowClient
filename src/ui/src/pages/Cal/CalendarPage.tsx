import React, { useEffect, useMemo, useState, useRef } from 'react';
import { Calendar, momentLocalizer, Views, type View } from 'react-big-calendar';
import { useLocation } from 'react-router-dom';
import moment from 'moment';
import 'moment/dist/locale/it';
import 'moment/dist/locale/de';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import './CalendarPage.css';
import type { CalendarOccurrence, DavCollection as DAVCalendar, DavResource as DAVCalendarObject, EventDraft } from '../../../../electron/core/davTypes';
import { parseCalendar } from '../../../../electron/core/calendar';
import { useAuth } from '../../contexts/AuthContext';
import DesktopDialog from '../../components/frame/DesktopDialog';
import { dav, errorText, exportText, localDate, useDavText } from '../../components/cal/davUi';
import { useCalContext } from '../../contexts/cal/CalContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useNotification } from '../../contexts/NotificationContext';
import { FiAlignLeft, FiChevronLeft, FiChevronRight, FiClock, FiDownload, FiMapPin, FiPlus, FiRefreshCw, FiSearch, FiUpload, FiX } from 'react-icons/fi';
import NewEventComponent from '../../components/cal/NewEventComponent';


type FlatCalendarEntry = {
    calendar: DAVCalendar;
    accountEmail: string;
    accountHost: string;
    accountLabel?: string;
};

// Day and week views open at the working day instead of midnight.
const WORKDAY_START = new Date(1970, 0, 1, 7);

const EMPTY_EVENT = {
    title: '',
    description: '',
    location: '',
    startDate: '',
    startTime: '09:00',
    endDate: '',
    endTime: '10:00',
    allDay: false,
    calendarIndex: 0,
    recurrence: '' as '' | NonNullable<EventDraft['recurrence']>,
    attendees: '',
    alarm: '',
};

type RichEvent = CalendarOccurrence & {
    calendarObject: DAVCalendarObject; calendar: DAVCalendar;
    calendarIndex: number; color: string; start: Date; end: Date;
};

const CalendarPage: React.FC = () => {
    const { calendars, reload, refresh } = useCalContext();
    const { user } = useAuth();
    const { addNotification } = useNotification();
    const { t, language } = useLanguage();
    const l = useDavText();
    // The week view takes its first day from Moment's global locale, not from `culture`.
    const localizer = useMemo(() => { moment.locale(language); return momentLocalizer(moment); }, [language]);
    const { search: navigationSearch } = useLocation();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [busy, setBusy] = useState(false);
    const [scope, setScope] = useState<'one'|'series'>('one');
    const [imported, setImported] = useState<{data:string; title:string; target:number}|null>(null);
    const file = useRef<HTMLInputElement>(null);
    const appliedLink = useRef('');

    const [calEvents, setCalEvents] = useState<{ calendar: DAVCalendar; events: RichEvent[] }[]>([]);
    const [flatCalendars, setFlatCalendars] = useState<FlatCalendarEntry[]>([]);
    const [currentDate, setCurrentDate] = useState(new Date());
    const [currentView, setCurrentView] = useState<View>(Views.MONTH);

    // ── Event form state ──────────────────────────────────────────────────────
    const [showForm, setShowForm] = useState(false);
    const [isEditMode, setIsEditMode] = useState(false);
    const [editingObject, setEditingObject] = useState<RichEvent | null>(null);
    const [newEvent, setNewEvent] = useState({ ...EMPTY_EVENT });

    // ── Selected event detail ─────────────────────────────────────────────────
    const [selectedEvent, setSelectedEvent] = useState<RichEvent | null>(null);

    // ─────────────────────────────────────────────────────────────────────────

    const month = currentDate.getMonth(), year = currentDate.getFullYear();
    const setGroups = calendars.setAllAccountCalendars;
    useEffect(() => {
        let current = true;
        setLoading(true); setError(''); setSelectedEvent(null); setShowForm(false); setImported(null);
        setCalEvents([]); setFlatCalendars([]);
        void (async () => {
            const accountResults = await dav().davCalendars();
            if (!current) return;
            const flat: FlatCalendarEntry[] = [];
            for (const r of accountResults) {
                for (const cal of r.calendars) {
                    flat.push({ calendar: cal, accountEmail: r.accountEmail, accountHost: r.accountHost, accountLabel: r.accountLabel });
                }
            }
            setFlatCalendars(flat);
            setGroups(accountResults);
            const failures = accountResults.filter(r => r.error).map(r => r.accountEmail);
            const all = await Promise.all(flat.map(async ({ calendar, accountEmail, accountHost }, calendarIndex) => {
                try {
                    const rows = await dav().davCalendarRange({ account: { email: accountEmail, host: accountHost }, collectionUrl: calendar.url,
                        startMs: +new Date(year, month, -6), endMs: +new Date(year, month + 2, 2) });
                    return { calendar, events: rows.flatMap(({resource, occurrences}) => occurrences.map(e => ({
                        ...e, calendar, calendarIndex, calendarObject: resource, start: new Date(e.startMs), end: new Date(e.endMs),
                        color: calendar.calendarColor?.slice(0,7) || '#375b87',
                    }))) };
                } catch (e) { failures.push(`${calendar.displayName}: ${errorText(e)}`); return {calendar, events: []}; }
            }));
            if (current) { setCalEvents(all); setError(failures.join(' · ')); }
        })().catch(e => { if (current) setError(errorText(e)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [month, year, reload, user.accountId, setGroups]);

    useEffect(() => {
        const params = new URLSearchParams(navigationSearch), raw = params.get('start');
        if (!params.get('eventId') || !raw) return;
        const start = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
        if (Number.isFinite(start)) setCurrentDate(new Date(start));
    }, [navigationSearch]);
    useEffect(() => {
        if (!navigationSearch || appliedLink.current === navigationSearch) return;
        const p = new URLSearchParams(navigationSearch), raw = p.get('start') || '';
        const start = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
        const row = calEvents.flatMap(g => g.events).find(e => e.uid === p.get('eventId') && e.startMs === start &&
            e.accountEmail === p.get('email') && e.accountHost === p.get('host') && (!p.get('calendarUrl') || e.calendarUrl === p.get('calendarUrl')));
        if (row) { setSelectedEvent(row); setScope('one'); appliedLink.current = navigationSearch; }
    }, [navigationSearch, calEvents]);
    const events = calEvents.filter(({calendar}) => calendars.getCalendarVisiblity(calendar)).flatMap(c => c.events)
        .filter(e => [e.title,e.description,e.location].join(' ').toLowerCase().includes(search.trim().toLowerCase()));

    // ── Navigate ──────────────────────────────────────────────────────────────
    const handleNavigate = (date: Date) => {
        setCurrentDate(date);
    };

    // ── Slot select (new event) ───────────────────────────────────────────────
    const handleSelectSlot = ({ start, end }: { start: Date; end: Date }) => {
        const fmt = localDate;
        const fmtTime = (d: Date) => d.toTimeString().slice(0, 5);
        setNewEvent({
            ...EMPTY_EVENT,
            startDate: fmt(start),
            startTime: fmtTime(start),
            endDate: fmt(end),
            endTime: fmtTime(end),
            allDay: start.getHours() === 0 && end.getHours() === 0 && +end > +start,
            calendarIndex: flatCalendars.findIndex(c => c.calendar.canCreate),
        });
        setIsEditMode(false);
        setEditingObject(null);
        setSelectedEvent(null);
        setShowForm(true);
    };

    // ── Event click ───────────────────────────────────────────────────────────
    const handleSelectEvent = (event: RichEvent) => {
        setScope('one');
        setSelectedEvent(event);
    };

    // ── Open edit form from detail ────────────────────────────────────────────
    const handleEditEvent = (event: RichEvent) => {
        const series = event.recurring && scope === 'series';
        const start = series ? new Date(event.seriesStartMs) : event.start, end = series ? new Date(event.seriesEndMs) : event.end;
        const fmt = localDate;
        const fmtTime = (d: Date) => d.toTimeString().slice(0, 5);
        setNewEvent({
            ...EMPTY_EVENT,
            title: series ? event.seriesTitle : event.title,
            description: series ? event.seriesDescription : event.description,
            location: series ? event.seriesLocation : event.location,
            startDate: fmt(start),
            startTime: fmtTime(start),
            endDate: fmt(end),
            endTime: fmtTime(end),
            allDay: event.allDay,
            calendarIndex: event.calendarIndex ?? 0,
        });
        setIsEditMode(true);
        setEditingObject(event);
        setSelectedEvent(null);
        setShowForm(true);
    };

    // ── Save event ────────────────────────────────────────────────────────────
    const handleSaveEvent = async () => {
        if (!newEvent.title.trim()) {
            addNotification(t('cal.title'), 'Please enter an event title.', 'error');
            return;
        }
        if (!newEvent.startDate) {
            addNotification('', 'Please enter a start date.', 'error');
            return;
        }

        const startISO = newEvent.allDay
            ? newEvent.startDate
            : `${newEvent.startDate}T${newEvent.startTime}:00`;
        const endISO = newEvent.allDay
            ? newEvent.endDate || newEvent.startDate
            : `${newEvent.endDate || newEvent.startDate}T${newEvent.endTime}:00`;

        setBusy(true);
        try {
            const entry = flatCalendars[newEvent.calendarIndex];
            if (!entry) throw new Error('No writable calendar selected.');
            const target = { account: {email:entry.accountEmail,host:entry.accountHost}, collectionUrl:entry.calendar.url };
            const draft: EventDraft = { title:newEvent.title, description:newEvent.description, location:newEvent.location,
                allDay:newEvent.allDay, startDate: newEvent.allDay ? startISO : new Date(startISO).toISOString(),
                endDate:newEvent.allDay ? endISO : new Date(endISO).toISOString(),
                zone:Intl.DateTimeFormat().resolvedOptions().timeZone, recurrence:newEvent.recurrence || undefined,
                attendees:newEvent.attendees.split(/[,;]/).map(s => s.trim()).filter(Boolean), alarmMinutes:newEvent.alarm === '' ? undefined : Number(newEvent.alarm) };
            await dav().davEventAction(isEditMode && editingObject ?
                { ...target, kind:'edit', uid:editingObject.uid, recurrenceId:scope === 'one' ? editingObject.recurrenceId : undefined, resource:editingObject.calendarObject, draft } :
                { ...target, kind:'create', draft });
            addNotification(t('cal.calendar'), t(isEditMode ? 'cal.updated' : 'cal.created'), 'success');
            setShowForm(false);
            refresh();
        } catch (e) { addNotification(t('cal.calendar'), errorText(e), 'error'); } finally { setBusy(false); }
    };

    // ── Delete event ──────────────────────────────────────────────────────────
    const handleDeleteEvent = async (obj?: RichEvent | null) => {
        const target = obj ?? editingObject;
        if (!target || !window.confirm(`${t('cal.delete')}: ${target.title}?`)) return;
        setBusy(true);
        try {
            await dav().davEventAction({ kind:'remove', account:{email:target.accountEmail,host:target.accountHost}, collectionUrl:target.calendarUrl,
                resource:target.calendarObject, uid:target.uid, recurrenceId:scope === 'one' ? target.recurrenceId : undefined });
            addNotification('', t('cal.deleted'), 'success');
            setShowForm(false);
            setSelectedEvent(null);
            refresh();
        } catch (e) { addNotification(t('cal.calendar'), errorText(e), 'error'); } finally { setBusy(false); }
    };

    const eventStyleGetter = (event: RichEvent) => ({ style: { '--event': event.color } as React.CSSProperties });

    const todayEvents = events.filter((e) => {
        const today = new Date();
        return e.start.toDateString() === today.toDateString();
    });

    // ── Period heading and navigation ─────────────────────────────────────────
    const step = (direction: 1 | -1) => setCurrentDate(moment(currentDate).add(direction, currentView === Views.WEEK ? 'week' : currentView === Views.DAY ? 'day' : 'month').toDate());
    const heading = (() => {
        const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language, options);
        if (currentView === Views.DAY) return format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(currentDate);
        if (currentView === Views.MONTH) return format({ month: 'long', year: 'numeric' }).format(currentDate);
        const local = moment(currentDate);
        const [from, to] = currentView === Views.WEEK ? [local.clone().startOf('week'), local.clone().endOf('week')] : [local, local.clone().add(30, 'days')];
        return `${format({ day: 'numeric', month: 'short' }).format(from.toDate())} – ${format({ day: 'numeric', month: 'short', year: 'numeric' }).format(to.toDate())}`;
    })();
    const views = [[Views.MONTH, l('Month','Mese','Monat')], [Views.WEEK, l('Week','Settimana','Woche')], [Views.DAY, l('Day','Giorno','Tag')], [Views.AGENDA, 'Agenda']] as const;

    const writable = flatCalendars.findIndex(e => e.calendar.canCreate);
    const canManage = selectedEvent && (!selectedEvent.organizer || selectedEvent.organizer.toLowerCase() === selectedEvent.accountEmail.toLowerCase());

    return (
        <div className="mc-sheet calendar-page">
            {/* ── Toolbar ───────────────────────────────────────────── */}
            <header className="cal-toolbar">
                <h1>{heading}</h1>
                <span className="mc-muted cal-today-count">
                    {todayEvents.length === 0 ? t('cal.noEventsToday') : todayEvents.length === 1 ? l('1 event today','1 evento oggi','1 Termin heute') : `${todayEvents.length} ${t('cal.eventsToday')}`}
                </span>
                <div className="cal-toolbar-actions">
                    <div className="mc-search dav-search"><FiSearch aria-hidden="true" /><input aria-label={l('Search events','Cerca eventi','Termine suchen')} type="search" value={search}
                        placeholder={l('Search events','Cerca eventi','Termine suchen')} onChange={e => setSearch(e.target.value)} /></div>
                    <button className="mc-icon mc-quiet" onClick={refresh} title={t('mail.refresh')} aria-label={t('mail.refresh')}>
                        <FiRefreshCw className={loading ? 'spin' : ''} />
                    </button>
                    <button className="mc-icon mc-quiet" disabled={writable < 0} title={l('Import .ics','Importa .ics','.ics importieren')} aria-label={l('Import .ics','Importa .ics','.ics importieren')} onClick={() => file.current?.click()}><FiUpload /></button>
                    <input hidden ref={file} type="file" accept=".ics,text/calendar" onChange={async e => {
                        const selected = e.target.files?.[0]; e.target.value = '';
                        if (!selected) return;
                        try {
                            if (selected.size > 2_000_000) throw new Error('Calendar file exceeds 2 MB.');
                            const data = await selected.text(), comp = parseCalendar(data);
                            setImported({ data, title: String(comp.getFirstSubcomponent('vevent')?.getFirstPropertyValue('summary') ?? selected.name), target:writable });
                        } catch (err) { setError(errorText(err)); }
                    }} />
                    <button className="mc-btn mc-primary" disabled={writable < 0} onClick={() => {
                        const now = new Date();
                        setNewEvent({ ...EMPTY_EVENT, startDate: localDate(now), endDate: localDate(now), calendarIndex: writable });
                        setIsEditMode(false);
                        setEditingObject(null);
                        setSelectedEvent(null);
                        setShowForm(true);
                    }}>
                        <FiPlus /> {t('cal.newEvent')}
                    </button>
                </div>
                <div className="cal-toolbar-nav">
                    <button className="mc-btn" onClick={() => setCurrentDate(new Date())}>{t('cal.today')}</button>
                    <button className="mc-icon mc-quiet" title={l('Back','Indietro','Zurück')} aria-label={l('Back','Indietro','Zurück')} onClick={() => step(-1)}><FiChevronLeft /></button>
                    <button className="mc-icon mc-quiet" title={l('Next','Avanti','Weiter')} aria-label={l('Next','Avanti','Weiter')} onClick={() => step(1)}><FiChevronRight /></button>
                    <div className="mc-segment" role="group" aria-label={l('View','Vista','Ansicht')}>{views.map(([value, label]) =>
                        <button key={value} aria-pressed={currentView === value} onClick={() => setCurrentView(value)}>{label}</button>)}</div>
                </div>
            </header>
            {error && <div role="alert" className="mc-error cal-notice">{error}</div>}
            {loading ? <p className="mc-sr" role="status">{t('mail.loadingEmails')}</p> : !flatCalendars.length && <p className="mc-muted cal-notice">{l('No calendars available. Check CalDAV in account settings.','Nessun calendario disponibile. Controlla CalDAV nelle impostazioni.','Kein Kalender verfügbar. CalDAV in den Kontoeinstellungen prüfen.')}</p>}

            {/* ── Calendar ──────────────────────────────────────────── */}
            <div className="cal-body">
                <Calendar
                    localizer={localizer}
                    events={events}
                    startAccessor="start"
                    endAccessor="end"
                    selectable={writable >= 0}
                    toolbar={false}
                    scrollToTime={WORKDAY_START}
                    eventPropGetter={eventStyleGetter}
                    onSelectSlot={handleSelectSlot}
                    onSelectEvent={handleSelectEvent}
                    date={currentDate}
                    onNavigate={handleNavigate}
                    view={currentView}
                    onView={setCurrentView}
                    views={[Views.MONTH, Views.WEEK, Views.DAY, Views.AGENDA]}
                    popup
                    culture={language}
                    formats={{ dateFormat: 'D', dayFormat: 'ddd D' }}
                    messages={{ allDay: t('cal.allDay'), date: t('mail.date'), time: l('Time','Ora','Uhrzeit'), event: l('Event','Evento','Termin'),
                        noEventsInRange: l('No events in this period.','Nessun evento in questo periodo.','Keine Termine in diesem Zeitraum.'),
                        showMore: count => `+${count} ${l('more','altri','weitere')}` }}
                    tooltipAccessor={e => e.description || e.title}
                />
            </div>

            {/* ── Event detail popup ────────────────────────────────── */}
            {selectedEvent && (
                <DesktopDialog label={selectedEvent.title || t('cal.moreDetails')} onCancel={() => setSelectedEvent(null)}>
                    <header className="mc-dialog-head event-head" style={{ '--event': selectedEvent.color } as React.CSSProperties}>
                        <h2>{selectedEvent.title}</h2>
                        <button className="mc-icon mc-quiet" title={t('cal.close')} aria-label={t('cal.close')} onClick={() => setSelectedEvent(null)}><FiX /></button>
                    </header>
                    <div className="mc-dialog-body">
                            <p className="event-row"><FiClock aria-hidden="true" /><span>
                                {selectedEvent.start.toLocaleDateString(language, {weekday:'long',year:'numeric',month:'long',day:'numeric'})}
                                {!selectedEvent.allDay && <><br />{moment(selectedEvent.start).format('HH:mm')} – {moment(selectedEvent.end).format('HH:mm')}</>}
                            </span></p>
                            {selectedEvent.location && <p className="event-row"><FiMapPin aria-hidden="true" /><span>{selectedEvent.location}</span></p>}
                            {selectedEvent.description && <p className="event-row"><FiAlignLeft aria-hidden="true" /><span className="event-description">{selectedEvent.description}</span></p>}
                            <p className="mc-muted">{selectedEvent.calendar.displayName} · {selectedEvent.accountEmail}</p>
                            {selectedEvent.organizer && <p>{l('Organizer','Organizzatore','Organisator')}: {selectedEvent.organizer}</p>}
                            {selectedEvent.recurring && <label className="mc-field">{l('Change','Modifica','Ändern')} <select value={scope} onChange={e => setScope(e.target.value === 'series' ? 'series' : 'one')}>
                                <option value="one">{l('This occurrence','Questa occorrenza','Dieser Termin')}</option><option value="series">{l('Entire series','Intera serie','Ganze Serie')}</option></select></label>}
                            {selectedEvent.participation && <div className="dav-actions"><span>{selectedEvent.participation}</span>{(['ACCEPTED','TENTATIVE','DECLINED'] as const).map((part,i) =>
                                <button key={part} className="mc-btn" disabled={busy || !selectedEvent.calendar.scheduling || !selectedEvent.calendar.canEdit || selectedEvent.participation === part} onClick={async () => {
                                    setBusy(true);
                                    try { await dav().davEventAction({kind:'respond',account:{email:selectedEvent.accountEmail,host:selectedEvent.accountHost},collectionUrl:selectedEvent.calendarUrl,
                                        uid:selectedEvent.uid,resource:selectedEvent.calendarObject,recurrenceId:scope === 'one' ? selectedEvent.recurrenceId : undefined,participation:part}); setSelectedEvent(null); refresh(); }
                                    catch (e) { addNotification(t('cal.calendar'), errorText(e), 'error'); } finally { setBusy(false); }
                                }}>{[l('Accept','Accetta','Zusagen'),l('Tentative','Forse','Vielleicht'),l('Decline','Rifiuta','Absagen')][i]}</button>)}</div>}
                    </div>
                    <footer className="mc-dialog-foot">
                        <button className="mc-btn mc-quiet mc-push" onClick={() => exportText(`${selectedEvent.title || 'event'}.ics`,selectedEvent.calendarObject.data,'text/calendar')}><FiDownload />{l('Export series','Esporta serie','Serie exportieren')}</button>
                        {selectedEvent.calendarObject && <button className="mc-btn mc-danger"
                            disabled={!canManage || busy || !(selectedEvent.recurring && scope === 'one' ? selectedEvent.calendar.canEdit : selectedEvent.calendar.canDelete)}
                            onClick={() => handleDeleteEvent(selectedEvent)}>{t('cal.delete')}</button>}
                        <button className="mc-btn mc-primary" disabled={!canManage || !selectedEvent.calendar.canEdit || busy} onClick={() => handleEditEvent(selectedEvent)}>{t('cal.edit')}</button>
                    </footer>
                </DesktopDialog>
            )}
            {imported && <DesktopDialog label={l('Import event','Importa evento','Termin importieren')} onCancel={() => setImported(null)}>
                <header className="mc-dialog-head"><h2>{imported.title}</h2></header>
                <div className="mc-dialog-body"><p>{l('Import this event or invitation update? The server handles invitation delivery.','Importare questo evento o aggiornamento? Il server gestisce gli inviti.','Termin oder Einladung importieren? Der Server übernimmt den Versand.')}</p>
                <label className="mc-field">{t('cal.calendar')} <select value={imported.target} onChange={e => setImported({...imported,target:Number(e.target.value)})}>{flatCalendars.map((entry,i) => <option key={i} value={i} disabled={!entry.calendar.canCreate}>{entry.calendar.displayName} — {entry.accountEmail}</option>)}</select></label></div>
                <footer className="mc-dialog-foot"><button className="mc-btn" onClick={() => setImported(null)}>{t('cal.close')}</button>
                <button className="mc-btn mc-primary" disabled={busy} onClick={async () => {
                    const entry = flatCalendars[imported.target]; if (!entry) return; setBusy(true);
                    try { await dav().davEventAction({kind:'import', data:imported.data, account:{email:entry.accountEmail,host:entry.accountHost},collectionUrl:entry.calendar.url}); setImported(null); refresh(); }
                    catch(e) { addNotification(t('cal.calendar'),errorText(e),'error'); } finally { setBusy(false); }
                }}>{l('Import','Importa','Importieren')}</button></footer></DesktopDialog>}

            {/* ── New/edit event form ───────────────────────────────── */}
            {showForm && (
                <NewEventComponent
                    newEvent={newEvent}
                    setNewEvent={setNewEvent}
                    handleSaveEvent={handleSaveEvent}
                    closePopup={() => setShowForm(false)}
                    flatCalendars={flatCalendars}
                    isEdit={isEditMode}
                    saving={busy}
                    onDelete={isEditMode && editingObject ? () => handleDeleteEvent(editingObject) : undefined}
                />
            )}
        </div>
    );
};


export default CalendarPage;
