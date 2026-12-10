import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme, type ThemePreference } from '../../contexts/ThemeContext';
import { useLanguage, type Language } from '../../contexts/LanguageContext';
import DesktopPreferencesForm from './DesktopPreferencesForm';
import SieveSettings from './SieveSettings';
import { useSettingsCopy } from './settingsCopy';
import './SettingsPage.css';

const preview = import.meta.env.MODE === 'preview';
const services = ['imap', 'smtp', 'caldav', 'carddav', 'sieve'] as const;
type AccountItem = { id: string; email: string; host: string };

function portalOrigin(host: string) {
    if (!host || /[\s/@\\?#%]/u.test(host)) return;
    try { return new URL('https://' + host).origin; } catch { return; }
}

export default function SettingsPage() {
    const { account, logout, switchAccount, removeAccount } = useAuth();
    const { preference, setPreference } = useTheme();
    const { language, t, setLanguage } = useLanguage();
    const s = useSettingsCopy();
    const [accounts, setAccounts] = useState<AccountItem[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState('');
    const [reload, setReload] = useState(0);
    useEffect(() => {
        let current = true;
        setError(null);
        setNotice('');
        window.electron.auth.accounts().then(result => { if (current) setAccounts(result); })
            .catch(reason => { if (current) setError(reason instanceof Error ? reason.message : ''); });
        return () => { current = false; };
    }, [account?.id, reload]);

    async function action(run: () => Promise<unknown> | void, message?: string) {
        if (busy) return;
        setBusy(true); setError(null); setNotice('');
        try { await run(); if (message) setNotice(message); }
        catch (reason) { setError(reason instanceof Error ? reason.message : s('accountError')); }
        finally { setBusy(false); }
    }

    const portal = account && portalOrigin(account.host);
    return <div className="settings-page"><div className="settings-content">
        <header><h1>{t('settings.title')}</h1><p>{s('intro')}</p></header>
        <section className="settings-section" aria-labelledby="account-heading">
            <h2 id="account-heading">{t('settings.account')}</h2>
            {account ? <>
                <p className="settings-identity"><strong>{account.email}</strong><span>{account.host}</span></p>
                <h3>{s('services')}</h3>
                <p>{s('lastCheck')}</p>
                <dl className="settings-facts">{services.map(key =>
                    <div className="settings-fact" key={key}><dt>{s(key)}</dt><dd>{s(account.verified[key] ? 'verified' : 'unverified')}</dd></div>)}</dl>
                <p>{s('portalHint')}</p>
                {portal && !preview && <div className="settings-actions">
                    <a className="mc-btn" href={portal + '/'} target="_blank" rel="noopener noreferrer">{s('portal')}</a>
                    <a className="mc-btn" href={portal + '/SOGo/'} target="_blank" rel="noopener noreferrer">{s('webmail')}</a>
                </div>}
                {preview && <p>{s('offline')}</p>}
            </> : <p>{s('noAccount')}</p>}
            <h3>{s('savedAccounts')}</h3>
            {accounts.length > 0 && <ul className="settings-accounts">{accounts.map(item => <li key={item.id}>
                <span><strong>{item.email}</strong><small>{item.host}</small></span>
                {item.id === account?.id ? <span className="settings-pill">{s('current')}</span> : <>
                    <button className="mc-btn" disabled={busy} onClick={() => void action(() => switchAccount(item.id))}>{s('switch')}</button>
                    {!preview && <button className="mc-btn mc-danger" disabled={busy} onClick={() => {
                        if (window.confirm(s('removeConfirm', `${item.email} · ${item.host}`))) void action(async () => {
                            await removeAccount(item.id);
                            setAccounts(previous => previous.filter(a => a.id !== item.id));
                        }, s('removed'));
                    }}>{s('remove')}</button>}
                </>}
            </li>)}</ul>}
            {!preview && <div className="settings-actions"><Link className="mc-btn" to="/auth?add=1">{t('nav.addAccount')}</Link>
                {account && <button className="mc-btn" disabled={busy} onClick={() => void action(logout)}>{t('nav.logout')}</button>}</div>}
            {error !== null && <p role="alert" className="mc-error">{error || s('accountsError')} <button className="mc-btn" onClick={() => setReload(value => value + 1)}>{s('refreshAccounts')}</button></p>}
            {notice && <p role="status">{notice}</p>}
        </section>
        <section className="settings-section" aria-labelledby="appearance-heading">
            <h2 id="appearance-heading">{s('appearance')}</h2>
            <div className="settings-grid"><label className="settings-field">{t('settings.theme')}
                <select value={preference} onChange={event => setPreference(event.target.value as ThemePreference)}>
                    <option value="system">{s('system')}</option><option value="light">{s('light')}</option><option value="dark">{s('dark')}</option>
                </select>
            </label><label className="settings-field">{t('settings.language')}
                <select value={language} onChange={event => setLanguage(event.target.value as Language)}>
                    <option value="en" lang="en">English</option><option value="de" lang="de">Deutsch</option><option value="it" lang="it">Italiano</option>
                </select>
            </label></div>
        </section>
        {account && <><DesktopPreferencesForm key={`prefs-${account.id}`} /><SieveSettings key={`sieve-${account.id}`} /></>}
        {!preview && <section className="settings-section" aria-labelledby="legacy-heading">
            <h2 id="legacy-heading">{s('legacy')}</h2>
            <p>{s('legacyHint')}</p>
            <button className="mc-btn" disabled={busy} onClick={() => {
                if (window.confirm(s('forgetConfirm'))) void action(() => window.electron.desktop.forgetLegacyApiKey(), s('forgotten'));
            }}>{s('forget')}</button>
        </section>}
    </div></div>;
}
