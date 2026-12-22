import DesktopDialog from './DesktopDialog';
import { useLanguage } from '../../contexts/LanguageContext';
import './UpdateModal.css';

export default function UpdateModal({ currentVersion, latestVersion, releaseName, releaseNotes, releaseUrl, onDismiss }: Omit<UpdateInfo, 'updateAvailable'> & {onDismiss:()=>void}) {
    const { t } = useLanguage();
    const allowed = /^https:\/\/github\.com\/JAWS-Developers-Opensource\/MailcowClient\/releases(?:\/[\w./%-]*)?$/i.test(releaseUrl);
    return <DesktopDialog label={t('app.update')} onCancel={onDismiss} className="update-modal">
        <header className="mc-dialog-head"><h2>{t('app.update')}</h2></header>
        <div className="mc-dialog-body update-body"><p>{t('app.current')}: {currentVersion} · {t('app.latest')}: {latestVersion}</p>
            {releaseName && <strong>{releaseName}</strong>}{releaseNotes && <details><summary>{t('app.changes')}</summary><pre>{releaseNotes}</pre></details>}
        </div>
        <footer className="mc-dialog-foot"><button className="mc-btn" onClick={onDismiss}>{t('app.later')}</button>{allowed && <a className="mc-btn mc-primary" href={releaseUrl} target="_blank" rel="noopener noreferrer">{t('app.release')}</a>}</footer>
    </DesktopDialog>;
}
