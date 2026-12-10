import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { FiMail, FiCalendar, FiUsers, FiSettings, FiPlus, FiLogOut, FiCheck } from 'react-icons/fi';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import logo from '../../../images/desktopIcon.png';
import './SideBarComponent.css';

const destinations = [['mail', FiMail], ['calendar', FiCalendar], ['contacts', FiUsers], ['settings', FiSettings]] as const;

export default function Sidebar() {
    const { t } = useLanguage();
    const { account, switchAccount, logout } = useAuth();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [accounts, setAccounts] = useState<{id:string;email:string;host:string}[]>([]);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        let current = true;
        setAccounts([]);
        setFailed(false);
        window.electron.auth.accounts().then(list => { if (current) setAccounts(list); }).catch(() => { if (current) setFailed(true); });
        const dismiss = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node)) setOpen(false); };
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); toggle.current?.focus(); } };
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', escape);
        return () => { current = false; document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
    }, [open]);
    async function run(action: () => Promise<void>) {
        setBusy(true); setFailed(false);
        try { await action(); setOpen(false); toggle.current?.focus(); } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    return <nav className="app-rail" aria-label={t('app.navigation')}>
        <div className="rail-brand" title="Mailcow"><img src={logo} alt="Mailcow" /></div>
        <div className="rail-links">{destinations.map(([section, Icon]) =>
            <NavLink key={section} to={`/${section}`} title={t(`nav.${section}`)} className={({ isActive }) => `rail-link${isActive ? ' active' : ''}`}>
                <Icon aria-hidden="true" /><span>{t(`nav.${section}`)}</span>
            </NavLink>)}</div>
        <div className="rail-account" ref={panel}>
            <button type="button" ref={toggle} className="mc-icon mc-quiet rail-switch" aria-label={t('nav.accounts')} title={t('nav.accounts')} aria-expanded={open} onClick={() => setOpen(!open)}>
                <span className="mc-avatar">{account?.email.charAt(0).toUpperCase() || '•'}</span>
            </button>
            {open && <section className="account-flyout" aria-label={t('nav.accounts')}>
                <h2>{t('nav.accounts')}</h2>
                {(accounts.length ? accounts : account ? [account] : []).map(a => <button key={a.id} className="account-row" disabled={busy || account?.id === a.id} onClick={() => run(() => switchAccount(a.id))}>
                    <span className="mc-avatar">{a.email.charAt(0).toUpperCase()}</span><span>{a.email}<small>{a.host}</small></span>{account?.id === a.id && <FiCheck />}
                </button>)}
                {failed && <p role="alert" className="mc-error">{t('app.accountError')}</p>}
                <button className="mc-btn mc-quiet" onClick={() => { setOpen(false); navigate('/auth?add=1'); }}><FiPlus />{t('nav.addAccount')}</button>
                <button className="mc-btn mc-quiet" disabled={busy} onClick={() => run(logout)}><FiLogOut />{t('nav.logout')}</button>
            </section>}
        </div>
    </nav>;
}
