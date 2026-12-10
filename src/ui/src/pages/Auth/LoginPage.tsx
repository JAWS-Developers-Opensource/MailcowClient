import { useEffect, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import './LoginPage.css';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import logo from '../../../images/desktopIcon.png';
import { errorCopy, onboarding } from './copy';
import type { AccountPublic, Discovery, Protocol } from '../../../../electron/core/auth-contract';

const protocols: Protocol[] = ['imap', 'smtp', 'caldav', 'carddav', 'sieve'];
export default function LoginPage() {
    const { account, login, loading, restoreError } = useAuth();
    const [query] = useSearchParams();
    const { language } = useLanguage();
    const c = onboarding[language];
    const [email, setEmail] = useState(''), [host, setHost] = useState(''), [password, setPassword] = useState('');
    const [config, setConfig] = useState<Discovery>(), [done, setDone] = useState<AccountPublic>();
    const [guided, setGuided] = useState(false), [trusted, setTrusted] = useState(false), [busy, setBusy] = useState(false);
    const [error, setError] = useState<unknown>(null);
    const step = useRef<HTMLHeadingElement>(null), sequence = useRef(0);
    useEffect(() => { if (config || done) step.current?.focus(); }, [config, done]);
    useEffect(() => () => { ++sequence.current; }, []);
    const run = async <T,>(request: () => Promise<T>, accept: (v: T) => void) => {
        const seq = ++sequence.current;
        setBusy(true); setError(null);
        try { const result = await request(); if (seq === sequence.current) accept(result); }
        catch (e) { if (seq === sequence.current) setError(e); }
        finally { if (seq === sequence.current) setBusy(false); }
    };
    if (account && !query.has('add')) return <Navigate to="/mail" replace />;
    const bridge = window.electron.auth;
    const input = { ticket: config?.ticket ?? '', trustHosts: trusted ? config?.trustHosts ?? [] : [] };
    const canConnect = !busy && (trusted || !config?.trustHosts.length);
    return <main className="mc-onboard">
        <section className="mc-onboard-card" aria-labelledby="connect-title">
            <header><img src={logo} alt="" width="44" height="44" /><span>MailcowClient</span></header>
            <h1 id="connect-title" ref={step} tabIndex={-1}>{done ? c.done : config ? c.services : c.title}</h1>
            {!config ? <form onSubmit={e => { e.preventDefault(); void run(() => bridge.discover({ email, host }), setConfig); }}>
                <p>{c.intro}</p>
                <label htmlFor="mc-email">{c.email}</label>
                <input id="mc-email" type="email" autoComplete="username" required maxLength={254} placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
                <label htmlFor="mc-host">{c.host}</label>
                <input id="mc-host" required maxLength={300} autoCapitalize="none" spellCheck={false} placeholder="mail.example.com" value={host} onChange={e => setHost(e.target.value)} />
                <button className="mc-primary" disabled={busy || loading}>{c.discover}</button>
            </form> : <>
                <p className="mc-identity">{config.email} · {config.host}</p>
                <dl>{protocols.map(p => <div key={p}><dt>{c[p]}</dt><dd>
                    {done ? done.verified[p] ? c.verified : c.unverified : c[config.services[p]]}
                    {!done && (p === 'imap' || p === 'smtp') && <small>{config[p].host}:{config[p].port} · {config[p].secure ? c.tls : c.starttls}</small>}
                </dd></div>)}</dl>
                {done ? <button className="mc-primary" onClick={() => login(done)}>{c.continue}</button> : <>
                    {config.trustHosts.length > 0 && <label className="mc-trust"><input type="checkbox" checked={trusted} onChange={e => setTrusted(e.target.checked)} />{c.trust} {config.trustHosts.join(', ')}</label>}
                    <p>{config.native ? `${c.nativeHelp} ${config.issuer ?? ''}` : c.noNative}</p>
                    {config.native && <button type="button" disabled={!canConnect} onClick={() => void run(() => bridge.native(input), setDone)}>{c.native}</button>}
                    <button type="button" disabled={busy} onClick={() => void run(() => bridge.openWeb({ ticket: config.ticket }), () => setGuided(true))}>{c.guided}</button>
                    {guided && <aside role="status"><strong>{c.opened}</strong><p>{c.help}</p></aside>}
                    <form onSubmit={e => {
                        e.preventDefault(); const credential = password;
                        setPassword(''); void run(() => bridge.password({ ...input, password: credential }), setDone);
                    }}>
                        <label htmlFor="mc-password">{c.password}</label>
                        <input id="mc-password" type="password" autoComplete="current-password" aria-describedby="mc-password-help" required maxLength={4096} value={password} onChange={e => setPassword(e.target.value)} />
                        <small id="mc-password-help">{c.passwordHelp}</small>
                        <button className="mc-primary" disabled={!canConnect}>{c.signIn}</button>
                    </form>
                    <button className="mc-text" type="button" disabled={busy} onClick={() => { setConfig(undefined); setGuided(false); setTrusted(false); setPassword(''); setError(null); }}>{c.back}</button>
                </>}
            </>}
            {(busy || loading) && <p role="status">{c.working} {busy && <button type="button" onClick={() => { void bridge.cancel().catch(setError); }}>{c.cancel}</button>}</p>}
            {(error || (!config && restoreError)) ? <p className="mc-error" role="alert">{errorCopy(error ?? restoreError, c)}</p> : null}
            <footer>{c.vaultNote}</footer>
        </section>
    </main>;
}
