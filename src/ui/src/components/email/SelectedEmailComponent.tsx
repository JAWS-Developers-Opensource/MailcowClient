import React, { useMemo, useState, type ReactNode } from 'react';
import './SelectedEmailComponent.css';
import type { ComposeSeed, ImapEmailBody } from '../../types/mail.types';
import ComposeEmailComponent from './ComposeEmailComponent';
import { useLanguage } from '../../contexts/LanguageContext';
import { FiCornerUpLeft, FiCornerUpRight, FiTrash2, FiMail, FiInfo, FiFlag, FiFolder } from 'react-icons/fi';
import { useTheme } from '../../contexts/ThemeContext';
import Avatar from '../frame/Avatar';
import { formattedHtml, messageDate, responseSeed, senderName, textHtml } from './messagePresentation';

interface Props {
    email: ImapEmailBody;
    onDelete?: () => void;
    onMove?: (toFolder: string) => void;
    onMarkUnread?: () => void;
    folders?: string[];
    folder?: string;
    mailbox?: string;
    host?: string;
    leading?: ReactNode;
    flagged?: boolean;
    onFlag?: () => void;
}

const ReplyAll = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 14 8 9l5-5M7 14 2 9l5-5M8 9h7a7 7 0 0 1 7 7v4" /></svg>;

const SelectedEmailComponent: React.FC<Props> = ({
    email, onDelete, onMove, onMarkUnread, folders = [], folder, mailbox = '', host = '', leading, flagged = false, onFlag,
}) => {
    const { t, language } = useLanguage();
    const { theme } = useTheme();
    const [compose, setCompose] = useState<ComposeSeed>();
    const [showRawHeaders, setShowRawHeaders] = useState(false);
    const processedHtml = useMemo(() => {
        const content = email.bodyHtml ? formattedHtml(email.bodyHtml) : textHtml(email.bodyText || '');
        return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{color-scheme:${theme}}body{font-family:-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:15px;line-height:1.65;margin:0;padding:8px 28px 28px;max-width:78ch;${theme === 'dark' ? 'background:#181c19;color:#edf1ec' : 'background:#fff;color:#171b18'};overflow-wrap:anywhere}table{max-width:100%;border-collapse:collapse}pre{white-space:pre-wrap}blockquote{border-left:3px solid ${theme === 'dark' ? '#454e47' : '#cfd6cc'};margin:12px 0;padding:2px 16px}</style>
</head><body>${content}</body></html>`;
    }, [email.bodyHtml, email.bodyText, theme]);
    const respond = (kind: 'reply' | 'replyAll' | 'forward') => setCompose(responseSeed(kind, email, mailbox));

    // Repeat the address only when the header also carries a display name.
    const address = email.from?.match(/<([^<>]+)>\s*$/)?.[1];

    return (<>
        {compose && <ComposeEmailComponent seed={compose} account={{ email: mailbox, host }} onClose={() => setCompose(undefined)} />}
        <div className="selected-email">
            <div className="reader-toolbar" role="group" aria-label={t('mail.actions')}>
                {leading}
                <button className="mc-btn mc-primary" onClick={() => respond('reply')}><FiCornerUpLeft />{t('mail.reply')}</button>
                <button className="mc-btn" onClick={() => respond('replyAll')}><ReplyAll />{t('mail.replyAll')}</button>
                <button className="mc-btn" onClick={() => respond('forward')}><FiCornerUpRight />{t('mail.forward')}</button>
                <span className="reader-toolbar-gap" />
                {onFlag && <button className={`mc-icon mc-quiet${flagged ? ' is-flagged' : ''}`} aria-label={t(flagged ? 'mail.unflag' : 'mail.flag')} title={t(flagged ? 'mail.unflag' : 'mail.flag')} onClick={onFlag}><FiFlag /></button>}
                {onMarkUnread && <button className="mc-icon mc-quiet" aria-label={t('mail.markUnread')} title={t('mail.markUnread')} onClick={onMarkUnread}><FiMail /></button>}
                {onMove && <span className="mc-icon mc-quiet reader-move" title={t('mail.moveTo')}><FiFolder aria-hidden="true" /><select aria-label={t('mail.moveTo')} value="" onChange={event => { if (event.target.value) onMove(event.target.value); }}>
                    <option value="">{t('mail.moveTo')}</option>
                    {folders.filter(name => name !== folder).map(name => <option key={name} value={name}>{name}</option>)}
                </select></span>}
                {email.rawHeaders && <button className="mc-icon mc-quiet" aria-label={t('mail.details')} title={t('mail.details')} aria-expanded={showRawHeaders} onClick={() => setShowRawHeaders(!showRawHeaders)}><FiInfo /></button>}
                {onDelete && <button className="mc-icon mc-quiet mc-danger" aria-label={t('mail.delete')} title={t('mail.delete')} onClick={onDelete}><FiTrash2 /></button>}
            </div>
            <header className="reader-head">
                <h2>{email.subject || t('mail.noSubject')}</h2>
                <div className="reader-envelope">
                    <Avatar name={email.from || ''} size={44} />
                    <div>
                        <p><strong>{senderName(email.from || '')}</strong> <span>{address}</span></p>
                        <p>{t('mail.to')}: {email.to}{email.cc && <> · {t('compose.cc')}: {email.cc}</>}</p>
                    </div>
                    {email.date && <time dateTime={email.date}>{messageDate(email.date, language, true)}</time>}
                </div>
            </header>
            {showRawHeaders && <pre className="raw-headers" tabIndex={0}>{email.rawHeaders}</pre>}
            <iframe className="email-iframe" srcDoc={processedHtml} sandbox="" referrerPolicy="no-referrer" title={t('mail.body')} />
        </div>
    </>);
};

export default SelectedEmailComponent;
