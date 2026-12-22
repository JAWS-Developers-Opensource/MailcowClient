import { useState } from 'react';
import { FiSearch, FiSliders, FiX } from 'react-icons/fi';
import { useLanguage } from '../../contexts/LanguageContext';
import type { MailSearch as Criteria } from '../../types/mail.types';

export default function MailSearch({ onSearch }: {onSearch:(search:Criteria)=>void}) {
    const { t } = useLanguage();
    const [expanded,setExpanded] = useState(false);
    const [fields,setFields] = useState<Criteria>({});
    const set = (key:keyof Criteria,value:string|boolean) => setFields(old => ({...old,[key]:value || undefined}));
    return <form className="mail-search" role="search" onSubmit={event => {
        event.preventDefault();
        onSearch(Object.fromEntries(Object.entries(fields).filter(([,v]) => typeof v === 'string' ? v.trim() : v)));
        setExpanded(false);
    }} onKeyDown={event => { if (event.key === 'Escape') setExpanded(false); }}>
        <div className="mc-search"><FiSearch aria-hidden="true" />
            <input type="search" aria-label={t('mail.search')} placeholder={t('mail.search')} value={fields.text || ''} onChange={e => set('text',e.target.value)} />
            <button className="mc-sr" tabIndex={-1}>{t('mail.search')}</button>
            {Object.values(fields).some(Boolean) && <button type="button" className="mc-icon mc-quiet" title={t('mail.clear')} aria-label={t('mail.clear')} onClick={() => {setFields({}); onSearch({});}}><FiX /></button>}
            <button type="button" className="mc-icon mc-quiet" title={t('mail.filters')} aria-label={t('mail.filters')} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><FiSliders /></button>
        </div>
        {expanded && <fieldset className="mail-search-options"><legend>{t('mail.filters')}</legend>
            {([['from','mail.from'],['to','mail.to'],['subject','compose.subject'],['since','mail.after'],['before','mail.before']] as const).map(([field,label]) => <label className="mc-field" key={field}>{t(label)}<input type={field === 'since' || field === 'before' ? 'date' : 'text'} value={fields[field] ?? ''} onChange={e => set(field,e.target.value)} /></label>)}
            <label className="mc-check"><input type="checkbox" checked={!!fields.unread} onChange={e => set('unread',e.target.checked)} />{t('mail.unread')}</label>
            <label className="mc-check"><input type="checkbox" checked={!!fields.flagged} onChange={e => set('flagged',e.target.checked)} />{t('mail.flagged')}</label>
            <button className="mc-btn mc-primary">{t('mail.apply')}</button>
        </fieldset>}
    </form>;
}
