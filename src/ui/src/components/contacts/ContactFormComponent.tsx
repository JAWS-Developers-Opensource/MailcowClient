import React, { useState } from 'react';
import { FiX } from 'react-icons/fi';
import DesktopDialog from '../frame/DesktopDialog';
import { useDavText } from '../cal/davUi';
import { useLanguage } from '../../contexts/LanguageContext';
import { Contact } from '../../types/contact.types';

interface ContactFormProps {
    initial?: Partial<Contact>;
    onSave: (data: Omit<Contact, 'uid' | 'displayName'>) => void;
    onCancel: () => void;
    saving?: boolean;
}

const EMPTY: Omit<Contact, 'uid' | 'displayName'> = {
    firstName: '', lastName: '', email: '', phone: '', company: '', notes: '',
    title: '', birthday: '', address: '', city: '', country: '', website: '',
};

const ContactFormComponent: React.FC<ContactFormProps> = ({ initial, onSave, onCancel, saving }) => {
    const { t } = useLanguage();
    const l = useDavText();
    const [form, setForm] = useState<Omit<Contact, 'uid' | 'displayName'>>({
        ...EMPTY,
        firstName: initial?.firstName ?? '',
        lastName: initial?.lastName ?? '',
        email: initial?.email ?? '',
        phone: initial?.phone ?? '',
        company: initial?.company ?? '',
        notes: initial?.notes ?? '',
        title: initial?.title ?? '',
        birthday: initial?.birthday ?? '',
        address: initial?.address ?? '',
        city: initial?.city ?? '',
        country: initial?.country ?? '',
        website: initial?.website ?? '',
    });

    const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((prev) => ({ ...prev, [key]: e.target.value }));

    const heading = initial ? l('Edit contact','Modifica contatto','Kontakt bearbeiten') : t('contacts.newContact');
    return (
        <DesktopDialog label={heading} onCancel={onCancel}>
            <form onSubmit={event => { event.preventDefault(); onSave(form); }} noValidate>
                <header className="mc-dialog-head">
                    <h2>{heading}</h2>
                    <button type="button" onClick={onCancel} className="mc-icon mc-quiet" title={t('app.close')} aria-label={t('app.close')}><FiX /></button>
                </header>
                <div className="mc-dialog-body">
                    <div className="mc-form-row">
                        <label className="mc-field">{t('contacts.firstName')}<input autoFocus type="text" value={form.firstName} onChange={set('firstName')} /></label>
                        <label className="mc-field">{t('contacts.lastName')}<input type="text" value={form.lastName} onChange={set('lastName')} /></label>
                    </div>
                    <div className="mc-form-row">
                        <label className="mc-field">{t('contacts.email')}<input type="email" value={form.email} onChange={set('email')} placeholder="name@example.com" /></label>
                        <label className="mc-field">{t('contacts.phone')}<input type="tel" value={form.phone} onChange={set('phone')} /></label>
                    </div>
                    <div className="mc-form-row">
                        <label className="mc-field">{l('Company','Azienda','Firma')}<input type="text" value={form.company} onChange={set('company')} /></label>
                        <label className="mc-field">{l('Job title','Ruolo','Position')}<input type="text" value={form.title} onChange={set('title')} /></label>
                    </div>
                    <label className="mc-field">{l('Street address','Indirizzo','Straße')}<input type="text" value={form.address} onChange={set('address')} /></label>
                    <div className="mc-form-row">
                        <label className="mc-field">{l('City','Città','Ort')}<input type="text" value={form.city} onChange={set('city')} /></label>
                        <label className="mc-field">{l('Country','Paese','Land')}<input type="text" value={form.country} onChange={set('country')} /></label>
                    </div>
                    <div className="mc-form-row">
                        <label className="mc-field">{l('Birthday','Compleanno','Geburtstag')}<input type="date" value={form.birthday} onChange={set('birthday')} /></label>
                        <label className="mc-field">{l('Website','Sito web','Website')}<input type="url" value={form.website} onChange={set('website')} placeholder="https://example.com" /></label>
                    </div>
                    <label className="mc-field">{l('Notes','Note','Notizen')}<textarea value={form.notes} onChange={set('notes')} rows={3} /></label>
                </div>
                <footer className="mc-dialog-foot">
                    <button type="button" className="mc-btn" onClick={onCancel}>{t('contacts.cancel')}</button>
                    <button className="mc-btn mc-primary" disabled={saving}>{t('contacts.save')}</button>
                </footer>
            </form>
        </DesktopDialog>
    );
};

export default ContactFormComponent;
