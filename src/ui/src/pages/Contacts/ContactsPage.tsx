import React, { useState, useEffect, useMemo, type ReactNode } from 'react';
import './ContactsPage.css';
import type { DavCollection, DavResource } from '../../../../electron/core/davTypes';
import { parseVCard } from '../../../../electron/core/vcard';
import type { Contact } from '../../types/contact.types';
import { dav, errorText, useDavText } from '../../components/cal/davUi';
import { webLink } from '../../helpers/webLink';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import ContactFormComponent from '../../components/contacts/ContactFormComponent';
import { useNotification } from '../../contexts/NotificationContext';
import Avatar from '../../components/frame/Avatar';
import logo from '../../../images/desktopIcon.png';
import { FiArrowLeft, FiBook, FiBriefcase, FiCalendar, FiEdit2, FiFileText, FiGlobe, FiMail, FiMapPin, FiPhone, FiRefreshCw, FiSearch, FiTrash2, FiUserPlus } from 'react-icons/fi';

type CardRow = ReturnType<typeof parseVCard> & {vCard: DavResource};
const bookKey = (b: DavCollection | null) => b && JSON.stringify([b.accountHost,b.accountEmail,b.url]);
const ContactsPage: React.FC = () => {
    const { addNotification } = useNotification();
    const { user } = useAuth();
    const { t, language } = useLanguage();
    const l = useDavText();
    const [selectedKey, setSelectedKey] = useState('');

    const [addressBooks, setAddressBooks] = useState<DavCollection[]>([]);
    const [selectedBook, setSelectedBook] = useState<DavCollection | null>(null);
    const [contacts, setContacts] = useState<CardRow[]>([]);
    const [error,setError] = useState('');
    const [generation,setGeneration] = useState(0);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(false);

    const [showForm, setShowForm] = useState(false);
    const [editingContact, setEditingContact] = useState<CardRow | null>(null);
    const [saving, setSaving] = useState(false);

    // ── Load address books ────────────────────────────────────────────────────

    useEffect(() => {
        let current = true;
        setAddressBooks([]); setSelectedBook(null); setContacts([]); setError(''); setLoading(true);
        void dav().davAddressBooks().then(books => {
            if (!current) return;
            setAddressBooks(books); setSelectedBook(books.find(b => b.accountEmail === user.email && b.accountHost === user.host) ?? books[0] ?? null);
            if (!books.length) setLoading(false);
        }).catch(e => { if (current) { setError(errorText(e)); setLoading(false); } });
        return () => {current = false;};
    }, [user.email,user.host]);

    useEffect(() => {
        let current = true;
        setShowForm(false); setEditingContact(null); setContacts([]);
        if (!selectedBook) return;
        setLoading(true); setError('');
        void window.electron.cardFetchContacts(selectedBook).then(rows => {
            if (!current) return;
            const parsed: CardRow[] = [];
            let failed = 0;
            for (const r of rows as DavResource[]) {
                try { parsed.push({...parseVCard(r.data),vCard:r}); } catch { failed++; }
            }
            setContacts(parsed);
            if (failed) setError(`${failed} invalid vCard(s)`);
        }).catch(e => { if(current) setError(errorText(e)); }).finally(() => { if(current) setLoading(false); });
        return () => {current = false;};
    }, [selectedBook,generation]);
    const refresh = () => setGeneration(i => i+1);

    // ── Filter ────────────────────────────────────────────────────────────────

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return contacts.filter((c) =>
            c.displayName.toLowerCase().includes(q) ||
            c.emails.some(a => a.toLowerCase().includes(q)) ||
            c.company.toLowerCase().includes(q));
    }, [contacts, search]);

    // ── Create / update ───────────────────────────────────────────────────────

    const handleSave = async (data: Omit<Contact, 'uid' | 'displayName'>) => {
        if (!selectedBook) return;
        setSaving(true);
        try {
            if (editingContact) {
                await window.electron.cardUpdateContact({
                    vCard: editingContact.vCard,
                    ...data,
                });
                addNotification(t('nav.contacts'), l('Contact updated','Contatto aggiornato','Kontakt aktualisiert'), 'success');
            } else {
                await window.electron.cardCreateContact({
                    addressBook: selectedBook,
                    ...data,
                });
                addNotification(t('nav.contacts'), l('Contact created','Contatto creato','Kontakt erstellt'), 'success');
            }
            setShowForm(false);
            setEditingContact(null);
            refresh();
        } catch (e) {
            addNotification(t('nav.contacts'), errorText(e), 'error');
        }
        setSaving(false);
    };

    const handleDelete = async (contact: CardRow) => {
        if (!confirm(`${t('contacts.delete')} "${contact.displayName}"?`)) return;
        try {
            await window.electron.cardDeleteContact(contact.vCard);
            addNotification(t('nav.contacts'), l('Contact deleted','Contatto eliminato','Kontakt gelöscht'), 'success');
            refresh();
        } catch (e) {
            addNotification(t('nav.contacts'), errorText(e), 'error');
        }
    };

    const openEdit = (contact: CardRow) => {
        setEditingContact(contact);
        setShowForm(true);
    };

    const openNew = () => {
        setEditingContact(null);
        setShowForm(true);
    };

    // Alphabetical sections; names that do not start with a letter share "#".
    const sections = useMemo(() => {
        const collator = new Intl.Collator(language, { sensitivity: 'base' });
        const groups = new Map<string, CardRow[]>();
        for (const contact of [...filtered].sort((a, b) => collator.compare(a.displayName, b.displayName))) {
            const first = contact.displayName.trim().normalize('NFD').charAt(0).toLocaleUpperCase(language);
            const letter = /\p{L}/u.test(first) ? first : '#';
            groups.set(letter, [...(groups.get(letter) ?? []), contact]);
        }
        return [...groups];
    }, [filtered, language]);
    const selected = contacts.find(c => c.vCard.url === selectedKey);
    const website = selected?.website ? webLink(selected.website) : undefined;
    const place = selected && [selected.address, selected.city, selected.country].filter(Boolean).join(', ');
    const fact = (icon: ReactNode, label: string, value: ReactNode) => value ? <div className="contact-fact">{icon}<dt>{label}</dt><dd>{value}</dd></div> : null;

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <div className={`mc-workspace contacts-page${selected ? ' has-contact' : ''}`}>
            {showForm && (
                <ContactFormComponent
                    initial={editingContact ?? undefined}
                    onSave={handleSave}
                    onCancel={() => { setShowForm(false); setEditingContact(null); }}
                    saving={saving}
                />
            )}

            <aside className="mc-pane" aria-label={l('Address books','Rubriche','Adressbücher')}>
                <button className="mc-btn mc-primary mc-pane-primary" disabled={!selectedBook} onClick={openNew}><FiUserPlus aria-hidden="true" />{t('contacts.newContact')}</button>
                <h2 className="mc-pane-title">{l('Address books','Rubriche','Adressbücher')}</h2>
                {addressBooks.map((book) => {
                    const active = bookKey(selectedBook) === bookKey(book);
                    return <button key={bookKey(book)} className={`mc-nav-item${active ? ' mc-nav-item--active' : ''}`} aria-current={active ? 'true' : undefined} onClick={() => setSelectedBook(book)}>
                        <FiBook aria-hidden="true" /><span>{String(book.displayName ?? book.url)}</span>
                    </button>;
                })}
            </aside>

            <div className="mc-sheet">
                <section className="contacts-list" aria-label={t('nav.contacts')}>
                    <header className="contacts-list-head">
                        <h1>{t('nav.contacts')}</h1>
                        <button className="mc-icon mc-quiet" onClick={refresh} title={t('mail.refresh')} aria-label={t('mail.refresh')}><FiRefreshCw className={loading ? 'spin' : ''} /></button>
                        <div className="mc-search"><FiSearch aria-hidden="true" />
                            <input type="search" aria-label={l('Search contacts','Cerca contatti','Kontakte suchen')} placeholder={l('Search contacts','Cerca contatti','Kontakte suchen')} value={search} onChange={(e) => setSearch(e.target.value)} />
                        </div>
                    </header>
                    {error && <div role="alert" className="mc-error contacts-error">{error}</div>}
                    <div className="contacts-scroll">
                        {loading ? <p role="status" className="contacts-note">{t('mail.loadingEmails')}</p> : !filtered.length ? !error && (
                            <p className="contacts-note">{search ? l('No contacts match your search.','Nessun contatto corrisponde alla ricerca.','Keine passenden Kontakte.') : t('contacts.noContacts')}</p>
                        ) : sections.map(([letter, people]) => <div key={letter}>
                            <h2 className="contacts-letter">{letter}</h2>
                            {people.map(contact => {
                                const active = contact.vCard.url === selectedKey;
                                return <button key={contact.vCard.url} className={`contact-row${active ? ' contact-row--active' : ''}`} aria-current={active ? 'true' : undefined} onClick={() => setSelectedKey(contact.vCard.url)}>
                                    <Avatar name={contact.displayName} size={38} />
                                    <span><strong>{contact.displayName}</strong><small>{contact.email || contact.phone || contact.company}</small></span>
                                </button>;
                            })}
                        </div>)}
                    </div>
                </section>

                <section className="contact-detail" aria-label={l('Contact details','Dettagli contatto','Kontaktdetails')}>
                    {selected ? <>
                        <div className="contact-tools">
                            <button className="mc-icon mc-quiet contact-back" title={t('nav.contacts')} aria-label={t('nav.contacts')} onClick={() => setSelectedKey('')}><FiArrowLeft /></button>
                            <button className="mc-btn" onClick={() => openEdit(selected)}><FiEdit2 aria-hidden="true" />{t('cal.edit')}</button>
                            <button className="mc-icon mc-quiet mc-danger" title={t('contacts.delete')} aria-label={t('contacts.delete')} onClick={() => handleDelete(selected)}><FiTrash2 /></button>
                        </div>
                        <header className="contact-head">
                            <Avatar name={selected.displayName} size={88} />
                            <div><h2>{selected.displayName}</h2><p>{[selected.title, selected.company].filter(Boolean).join(' · ')}</p></div>
                        </header>
                        <dl>
                            {fact(<FiMail aria-hidden="true" />, t('contacts.email'), selected.email)}
                            {fact(<FiPhone aria-hidden="true" />, t('contacts.phone'), selected.phone)}
                            {fact(<FiBriefcase aria-hidden="true" />, l('Company','Azienda','Firma'), selected.company)}
                            {fact(<FiCalendar aria-hidden="true" />, l('Birthday','Compleanno','Geburtstag'), selected.birthday)}
                            {fact(<FiMapPin aria-hidden="true" />, l('Address','Indirizzo','Adresse'), place)}
                            {fact(<FiGlobe aria-hidden="true" />, l('Website','Sito web','Website'), website ? <a href={website} target="_blank" rel="noopener noreferrer">{selected.website}</a> : selected.website)}
                            {fact(<FiFileText aria-hidden="true" />, l('Notes','Note','Notizen'), selected.notes)}
                        </dl>
                    </> : <div className="mc-empty">
                        <img src={logo} alt="" />
                        <p>{l('Select a contact','Seleziona un contatto','Kontakt auswählen')}</p>
                        <small>{l('Their details will appear here.','Qui appariranno i suoi dettagli.','Die Details erscheinen hier.')}</small>
                    </div>}
                </section>
            </div>
        </div>
    );
};

export default ContactsPage;
