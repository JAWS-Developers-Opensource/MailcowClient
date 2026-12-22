import React, { useState, useEffect } from 'react';
import './ContactsPage.css';
import type { DavCollection, DavResource } from '../../../../electron/core/davTypes';
import { parseVCard } from '../../../../electron/core/vcard';
import type { Contact } from '../../types/contact.types';
import { dav, errorText } from '../../components/cal/davUi';
import { webLink } from '../../helpers/webLink';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import ContactFormComponent from '../../components/contacts/ContactFormComponent';
import { useNotification } from '../../contexts/NotificationContext';
import { FiSearch, FiUserPlus, FiRefreshCw, FiEdit2, FiTrash2 } from 'react-icons/fi';

type CardRow = ReturnType<typeof parseVCard> & {vCard: DavResource};
const bookKey = (b: DavCollection | null) => b && JSON.stringify([b.accountHost,b.accountEmail,b.url]);
const ContactsPage: React.FC = () => {
    const { addNotification } = useNotification();
    const { user } = useAuth();
    const { t } = useLanguage();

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

    const filtered = contacts.filter((c) => {
        const q = search.toLowerCase();
        return (
            c.displayName.toLowerCase().includes(q) ||
            c.emails.some(a => a.toLowerCase().includes(q)) ||
            c.company.toLowerCase().includes(q)
        );
    });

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
                addNotification("Contacts", 'Contact updated!', 'success');
            } else {
                await window.electron.cardCreateContact({
                    addressBook: selectedBook,
                    ...data,
                });
                addNotification("Contacts", 'Contact created!', 'success');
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
            addNotification("Contacts", 'Contact deleted.', 'success');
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

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <div className="contacts-page">
            {showForm && (
                <ContactFormComponent
                    initial={editingContact ?? undefined}
                    onSave={handleSave}
                    onCancel={() => { setShowForm(false); setEditingContact(null); }}
                    saving={saving}
                />
            )}

            {/* Sidebar: address books */}
            <div className="contacts-sidebar">
                <h2 className="contacts-sidebar-title">Address Books</h2>
                <ul className="address-book-list">
                    {addressBooks.map((book) => (
                        <li
                            key={bookKey(book)}
                            className={`address-book-item${bookKey(selectedBook) === bookKey(book) ? ' address-book-item--active' : ''}`}
                            onClick={() => setSelectedBook(book)}
                        >
                            📒 {String(book.displayName ?? book.url)}
                        </li>
                    ))}
                </ul>
            </div>

            {/* Main: contact list */}
            <div className="contacts-main">
                <div className="contacts-toolbar">
                    <div className="contacts-search-wrap">
                        <FiSearch size={14} className="contacts-search-icon" />
                        <input
                            className="contacts-search"
                            type="text"
                            placeholder="Search contacts…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <button className="contacts-new-btn" onClick={openNew}>
                        <FiUserPlus size={15} /> New Contact
                    </button>
                    <button
                        className="contacts-refresh-btn"
                        onClick={refresh}
                        title="Refresh"
                    >
                        <FiRefreshCw size={15} className={loading ? 'spin' : ''} />
                    </button>
                </div>

                {error && <div role="alert">{error}</div>}
                {loading ? (
                    <div className="contacts-loading">Loading contacts…</div>
                ) : filtered.length === 0 ? (
                    <div className="contacts-empty">
                        {search ? 'No contacts match your search.' : 'No contacts found. Add your first contact!'}
                    </div>
                ) : (
                    <div className="contacts-grid">
                        {filtered.map((contact) => (
                            <div key={contact.uid || contact.email} className="contact-card">
                                <div className="contact-avatar">
                                    {(contact.firstName?.[0] ?? contact.displayName?.[0] ?? '?').toUpperCase()}
                                </div>
                                <div className="contact-info">
                                    <div className="contact-name">{contact.displayName}</div>
                                    {contact.title && <div className="contact-detail contact-detail--title">💼 {contact.title}</div>}
                                    {contact.email && <div className="contact-detail">✉ {contact.email}</div>}
                                    {contact.phone && <div className="contact-detail">📞 {contact.phone}</div>}
                                    {contact.company && <div className="contact-detail">🏢 {contact.company}</div>}
                                    {contact.birthday && (
                                        <div className="contact-detail">🎂 {contact.birthday}</div>
                                    )}
                                    {(contact.city || contact.country) && (
                                        <div className="contact-detail">
                                            📍 {[contact.address, contact.city, contact.country].filter(Boolean).join(', ')}
                                        </div>
                                    )}
                                    {contact.website && (
                                        <div className="contact-detail">
                                            🌐 {webLink(contact.website)
                                                ? <a href={webLink(contact.website)} target="_blank" rel="noopener noreferrer" className="contact-link">{contact.website}</a>
                                                : contact.website}
                                        </div>
                                    )}
                                    {contact.notes && <div className="contact-detail contact-detail--notes">📝 {contact.notes}</div>}
                                </div>
                                <div className="contact-actions">
                                    <button
                                        className="contact-action-btn"
                                        onClick={() => openEdit(contact)}
                                        title="Edit"
                                    >
                                        <FiEdit2 size={14} />
                                    </button>
                                    <button
                                        className="contact-action-btn contact-action-btn--danger"
                                        onClick={() => handleDelete(contact)}
                                        title="Delete"
                                    >
                                        <FiTrash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ContactsPage;
