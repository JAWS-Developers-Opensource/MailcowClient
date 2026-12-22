import { useState, type CSSProperties } from 'react';
import './CalSideBarComponent.css';
import { FiCheck, FiChevronDown, FiChevronRight, FiPlus } from 'react-icons/fi';
import { useCalContext } from '../../contexts/cal/CalContext';
import { useNotification } from '../../contexts/NotificationContext';
import { dav, errorText, useDavText } from './davUi';
import { useLanguage } from '../../contexts/LanguageContext';

const PRESET_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c', '#e67e22', '#34495e'];

export const CalSideBarComponent = () => {
    const { calendars, refresh } = useCalContext();
    const { addNotification } = useNotification();
    const l = useDavText();
    const { t } = useLanguage();

    const [showNewCalForm, setShowNewCalForm] = useState(false);
    const [newCalName, setNewCalName] = useState('');
    const [newCalColor, setNewCalColor] = useState('#3498db');
    const [saving, setSaving] = useState(false);
    const [collapsedAccounts, setCollapsedAccounts] = useState<Set<string>>(new Set());
    const [selectedAccountKey, setSelectedAccountKey] = useState<string>('');

    const toggleAccountCollapse = (key: string) => {
        setCollapsedAccounts(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const handleCreateCalendar = async () => {
        if (!newCalName.trim()) {
            addNotification(t('nav.calendar'), l('Please enter a calendar name.','Inserisci un nome per il calendario.','Bitte einen Kalendernamen eingeben.'), 'error');
            return;
        }
        const group = grouped.find(g => JSON.stringify([g.accountEmail,g.accountHost]) === selectedAccountKey) ?? grouped[0];
        if (!group) {
            addNotification(t('nav.calendar'), l('Please select an account.','Seleziona un account.','Bitte ein Konto auswählen.'), 'error');
            return;
        }
        setSaving(true);
        try {
            await dav().davCreateCalendar({
                account: { email: group.accountEmail, host: group.accountHost },
                displayName: newCalName.trim(),
                color: newCalColor,
            });
            addNotification(t('nav.calendar'), `${l('Calendar created','Calendario creato','Kalender erstellt')}: ${newCalName}`, 'success');
            setShowNewCalForm(false);
            setNewCalName('');
            refresh();
        } catch (e) {
            addNotification(t('nav.calendar'), errorText(e), 'error');
        }
        setSaving(false);
    };

    const grouped = calendars.getCalendarsGroupedByAccount();

    return (
        <aside className="mc-pane cal-pane" aria-label={l('Calendars','Calendari','Kalender')}>
            <div className="cal-pane-head">
                <h2 className="mc-pane-title">{l('Calendars','Calendari','Kalender')}</h2>
                <button className="mc-icon mc-quiet" title={l('New calendar','Nuovo calendario','Neuer Kalender')} aria-label={l('New calendar','Nuovo calendario','Neuer Kalender')} aria-expanded={showNewCalForm} onClick={() => setShowNewCalForm(!showNewCalForm)}><FiPlus /></button>
            </div>

            {showNewCalForm && (
                <div className="new-cal-form">
                    <input
                        type="text"
                        aria-label={l('Calendar name','Nome calendario','Kalendername')} placeholder={l('Calendar name','Nome calendario','Kalendername')}
                        value={newCalName}
                        onChange={(e) => setNewCalName(e.target.value)}
                        className="mc-input"
                    />
                    {grouped.length > 1 && (
                        <select
                            className="mc-input"
                            aria-label={l('Account','Account','Konto')}
                            value={selectedAccountKey || JSON.stringify([grouped[0].accountEmail,grouped[0].accountHost])}
                            onChange={(e) => setSelectedAccountKey(e.target.value)}
                        >
                            {grouped.map(g => {
                                const key = JSON.stringify([g.accountEmail,g.accountHost]);
                                return (
                                    <option key={key} value={key}>
                                        {g.accountLabel || g.accountEmail}
                                    </option>
                                );
                            })}
                        </select>
                    )}
                    <div className="color-picker-row">
                        {PRESET_COLORS.map((c) => (
                            <button
                                key={c}
                                className="color-dot"
                                style={{ background: c }}
                                onClick={() => setNewCalColor(c)}
                                type="button"
                                aria-label={`${l('Color','Colore','Farbe')} ${c}`} aria-pressed={newCalColor === c}
                            >{newCalColor === c && <FiCheck aria-hidden="true" />}</button>
                        ))}
                    </div>
                    <div className="new-cal-actions">
                        <button className="mc-btn mc-primary" onClick={handleCreateCalendar} disabled={saving}>
                            {l('Create','Crea','Erstellen')}
                        </button>
                        <button className="mc-btn mc-quiet" onClick={() => setShowNewCalForm(false)}>
                            {t('app.cancel')}
                        </button>
                    </div>
                </div>
            )}

            {grouped.map(group => {
                const key = JSON.stringify([group.accountEmail,group.accountHost]);
                const isCollapsed = collapsedAccounts.has(key);
                return (
                    <div key={key} className="cal-account-section">
                        <button
                            className="cal-account-header"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleAccountCollapse(key)}
                        >
                            {isCollapsed ? <FiChevronRight /> : <FiChevronDown />}
                            <span className="cal-account-label">
                                {group.accountLabel || group.accountEmail}
                            </span>
                        </button>
                        {!isCollapsed && (
                            <ul className="calendar-list">
                                {group.entries.map(({ calendar, visibility }) => (
                                    <li key={calendar.url}>
                                        <label className="mc-nav-item">
                                            <input type="checkbox" className="calendar-checkbox" style={{ '--dot': calendar.calendarColor?.slice(0,7) ?? '#808080' } as CSSProperties}
                                                checked={visibility} onChange={() => calendars.setCalendarVisibility(calendar)} />
                                            <span>{String(calendar.displayName ?? calendar.url)}</span>
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                );
            })}
        </aside>
    );
};

