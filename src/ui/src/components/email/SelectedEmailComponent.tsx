import React, { useMemo, useState } from 'react';
import './SelectedEmailComponent.css';
import type { ComposeSeed, ImapEmailBody } from '../../types/mail.types';
import ComposeEmailComponent from './ComposeEmailComponent';
import { useLanguage } from '../../contexts/LanguageContext';
import { FiCornerUpLeft, FiCornerUpRight, FiTrash2, FiEyeOff, FiInfo } from 'react-icons/fi';
import { formattedHtml, initials, responseSeed, senderName, textHtml } from './messagePresentation';

interface Props {
    email: ImapEmailBody;
    onDelete?: () => void;
    onMove?: (toFolder: string) => void;
    onMarkUnread?: () => void;
    folders?: string[];
    folder?: string;
    mailbox?: string;
    host?: string;
}

const SelectedEmailComponent: React.FC<Props> = ({
    email, onDelete, onMove, onMarkUnread, folders = [], folder, mailbox = '', host = '',
}) => {
    const { t } = useLanguage();
    const [compose, setCompose] = useState<ComposeSeed>();
    const [showRawHeaders, setShowRawHeaders] = useState(false);
    const processedHtml = useMemo(() => {
        const content = email.bodyHtml ? formattedHtml(email.bodyHtml) : textHtml(email.bodyText || '');
        return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;font-size:14px;line-height:1.6;margin:0;padding:20px;overflow-wrap:anywhere}table{max-width:100%;border-collapse:collapse}pre{white-space:pre-wrap}blockquote{border-left:3px solid #cbd5e1;margin:8px 0;padding:4px 12px}</style>
</head><body>${content}</body></html>`;
    }, [email.bodyHtml, email.bodyText]);
    const respond = (kind: 'reply' | 'replyAll' | 'forward') => setCompose(responseSeed(kind, email, mailbox));

    return (
        <div className="selected-email">
            {compose && <ComposeEmailComponent seed={compose} account={{ email: mailbox, host }} onClose={() => setCompose(undefined)} />}
            <div className="selected-email-top">
                <div className="selected-email-header-row">
                    <div className="selected-email-sender-info">
                        <div className="selected-email-avatar" style={{ background: 'var(--accent-color, #375b87)' }}>
                            {initials(senderName(email.from || ''))}
                        </div>
                        <h2 className="selected-email-subject">{email.subject}</h2>
                    </div>
                    <div className="selected-email-actions">
                        <button className="email-action-btn" onClick={() => respond('reply')}><FiCornerUpLeft size={13} />{t('mail.reply')}</button>
                        <button className="email-action-btn" onClick={() => respond('replyAll')}><FiCornerUpLeft size={13} />{t('mail.replyAll')}</button>
                        <button className="email-action-btn" onClick={() => respond('forward')}><FiCornerUpRight size={13} />{t('mail.forward')}</button>
                        {onDelete && <button className="email-action-btn email-action-btn--danger" onClick={onDelete}><FiTrash2 size={13} />{t('mail.delete')}</button>}
                        {onMarkUnread && <button className="email-action-btn" onClick={onMarkUnread}><FiEyeOff size={13} />{t('mail.markUnread')}</button>}
                        {email.rawHeaders && <button className="email-action-btn" aria-expanded={showRawHeaders} onClick={() => setShowRawHeaders(!showRawHeaders)}><FiInfo size={13} />{t('mail.details')}</button>}
                        {onMove && <select className="mc-input" aria-label={t('mail.moveTo')} value="" onChange={event => { if (event.target.value) onMove(event.target.value); }}>
                            <option value="">{t('mail.moveTo')}</option>
                            {folders.filter(name => name !== folder).map(name => <option key={name} value={name}>{name}</option>)}
                        </select>}
                    </div>
                </div>
                <div className="selected-email-divider" />
            </div>
            {showRawHeaders && <div className="raw-headers-panel"><pre className="raw-headers-pre">{email.rawHeaders}</pre></div>}
            <div className="selected-email-body">
                <iframe className="email-iframe" srcDoc={processedHtml} sandbox="" referrerPolicy="no-referrer" title={t('mail.reader')} />
            </div>
        </div>
    );
};

export default SelectedEmailComponent;
