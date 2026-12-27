import { useState } from 'react';
import DesktopDialog from './DesktopDialog';
import { useLanguage } from '../../contexts/LanguageContext';
import './UpdateModal.css';

export default function UpdateModal({ ready, currentVersion, latestVersion, releaseName, releaseNotes, releaseUrl, onDismiss }: Omit<UpdateInfo, 'updateAvailable'> & {onDismiss:()=>void}) {
    const { t } = useLanguage();
    const [state, setState] = useState<'idle' | 'installing' | 'failed'>('idle');
    const installing = state === 'installing';
    const allowed = /^https:\/\/github\.com\/JAWS-Developers-Opensource\/MailcowClient\/releases(?:\/[\w./%-]*)?$/i.test(releaseUrl);
    const install = () => {
        setState('installing');
        // On success the app quits.
        window.electron.installUpdate().catch(() => setState('failed'));
    };
    return <DesktopDialog label={t('app.update')} onCancel={() => { if (!installing) onDismiss(); }} className="update-modal">
        <header className="mc-dialog-head"><h2>{t('app.update')}</h2></header>
        <div className="mc-dialog-body update-body"><p>{t('app.current')}: {currentVersion} · {t('app.latest')}: {latestVersion}</p>
            {ready && <p>{t('app.installHint')}</p>}
            {releaseName && <strong>{releaseName}</strong>}{releaseNotes && <details><summary>{t('app.changes')}</summary><pre>{releaseNotes}</pre></details>}
            {state === 'failed' && <p role="alert" className="mc-error">{t('app.installError')}</p>}
        </div>
        <footer className="mc-dialog-foot">
            <button className="mc-btn" onClick={onDismiss} disabled={installing}>{t('app.later')}</button>
            {allowed && <a className={ready ? 'mc-btn' : 'mc-btn mc-primary'} href={releaseUrl} target="_blank" rel="noopener noreferrer">{t('app.release')}</a>}
            {ready && <button className="mc-btn mc-primary" onClick={install} disabled={installing}>{t(installing ? 'app.installing' : 'app.install')}</button>}
        </footer>
    </DesktopDialog>;
}
