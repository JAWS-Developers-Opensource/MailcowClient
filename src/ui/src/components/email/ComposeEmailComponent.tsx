import React, { useState, useRef, useCallback, useEffect } from 'react';
import './ComposeEmailComponent.css';
import { useNotification } from '../../contexts/NotificationContext';
import {
    FiMaximize2, FiMinimize2, FiX, FiBold, FiItalic, FiUnderline,
    FiLink, FiList, FiAlignLeft, FiAlignCenter, FiAlignRight,
    FiMinus, FiSend, FiCheck,
} from 'react-icons/fi';
import { MdFormatListNumbered, MdFormatStrikethrough, MdFormatColorText } from 'react-icons/md';
import type { ComposeSeed, MailAccount } from '../../types/mail.types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useDavText as useInlineText } from '../cal/davUi';
import { formattedHtml, textHtml } from './messagePresentation';

interface ComposeEmailProps {
    onClose: () => void;
    initialTo?: string;
    initialSubject?: string;
    initialBody?: string;
    seed?: ComposeSeed;
    account?: MailAccount;
}

const FONTS = ['Arial', 'Georgia', 'Trebuchet MS', 'Verdana', 'Courier New', 'Times New Roman'];
const SIZES = ['10', '12', '14', '16', '18', '20', '24', '28', '32'];

const ComposeEmailComponent: React.FC<ComposeEmailProps> = ({
    onClose,
    initialTo = '',
    initialSubject = '',
    initialBody = '',
    seed,
    account,
}) => {
    const { addNotification } = useNotification();
    const { t } = useLanguage();
    const l = useInlineText();
    const [link, setLink] = useState<string | null>(null);
    const savedRange = useRef<Range | undefined>(undefined);
    const [to, setTo] = useState(seed?.to ?? initialTo);
    const [cc, setCc] = useState(seed?.cc ?? '');
    const [bcc, setBcc] = useState(seed?.bcc ?? '');
    const [subject, setSubject] = useState(seed?.subject ?? initialSubject);
    const [sending, setSending] = useState(false);
    const [showCc, setShowCc] = useState(!!seed?.cc);
    const [showBcc, setShowBcc] = useState(!!seed?.bcc);
    const [fullscreen, setFullscreen] = useState(false);
    const [font, setFont] = useState('Arial');
    const [fontSize, setFontSize] = useState('14');
    const editorRef = useRef<HTMLDivElement>(null);
    const submissionRef = useRef<{ content: string; id: string } | undefined>(undefined);

    // Initialize editor content
    useEffect(() => {
        if (editorRef.current) {
            const body = seed?.body ?? initialBody;
            // oxlint-disable-next-line security/no-unsafe-syntax -- both branches escape or sanitize
            editorRef.current.innerHTML = seed?.isHtml === false ? textHtml(body) : formattedHtml(body);
        }
    }, [initialBody, seed]);

    // Note: document.execCommand is deprecated in the web spec but remains fully
    // supported in Electron's Chromium renderer. For a standalone web app a library
    // like Tiptap would be preferred; here we avoid an extra dependency.
    const exec = useCallback((command: string, value?: string) => {
        document.execCommand(command, false, value);
        editorRef.current?.focus();
    }, []);

    const handleFontChange = (newFont: string) => {
        setFont(newFont);
        restoreSelection();
        exec('fontName', newFont);
    };

    const handleFontSizeChange = (newSize: string) => {
        setFontSize(newSize);
        restoreSelection();
        // execCommand fontSize uses 1-7, so we use inline style via fontName trick
        exec('fontSize', '3');
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
            const fontElements = editorRef.current?.querySelectorAll('font[size="3"]');
            fontElements?.forEach((el) => {
                (el as HTMLElement).style.fontSize = newSize + 'px';
                el.removeAttribute('size');
            });
        }
    };

    // The link field and color picker take focus, so keep the editor's selection for them.
    const saveSelection = () => {
        const selection = window.getSelection();
        if (selection?.rangeCount && editorRef.current?.contains(selection.anchorNode)) savedRange.current = selection.getRangeAt(0).cloneRange();
    };
    const restoreSelection = () => {
        editorRef.current?.focus();
        const selection = window.getSelection();
        if (selection && savedRange.current) { selection.removeAllRanges(); selection.addRange(savedRange.current); }
    };
    const applyLink = () => {
        const raw = link?.trim();
        setLink(null);
        restoreSelection();
        if (!raw) return;
        const url = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;
        if (window.getSelection()?.isCollapsed) exec('insertHTML', `<a href="${textHtml(url).replace(/"/g, '&quot;')}">${textHtml(raw)}</a>`);
        else exec('createLink', url);
    };

    const getHtmlContent = () => editorRef.current?.innerHTML ?? '';

    const handleSend = async () => {
        if (!to.trim()) {
            addNotification(t('compose.newMessage'), t('compose.errorTo'), 'error');
            return;
        }
        if (!subject.trim()) {
            addNotification(t('compose.newMessage'), t('compose.errorSubject'), 'error');
            return;
        }
        setSending(true);
        try {
            const bodyHtml = getHtmlContent();
            const message = {
                to,
                cc: cc || undefined,
                bcc: bcc || undefined,
                subject,
                body: bodyHtml,
                isHtml: true,
                inReplyTo: seed?.inReplyTo,
                references: seed?.references,
            };
            const content = JSON.stringify(message);
            if (submissionRef.current?.content !== content) submissionRef.current = { content, id: crypto.randomUUID() };
            const result = await window.electron.mail.send({ ...message, account, submissionId: submissionRef.current.id });
            if (result.success) {
                addNotification(t('nav.mail'), result.warning ?? t('compose.sent'), result.warning ? 'info' : 'success');
                onClose();
            } else {
                if (result.delivery === 'failed') submissionRef.current = undefined;
                addNotification(t('nav.mail'), `${l('Send failed','Invio non riuscito','Senden fehlgeschlagen')}: ${result.error}`, 'error');
            }
        } catch (e: unknown) {
            addNotification(t('nav.mail'), e instanceof Error ? e.message : String(e), 'error');
        }
        setSending(false);
    };

    const title = seed?.inReplyTo || initialTo ? t('mail.reply') : t('compose.newMessage');
    const tool = (label: string, icon: React.ReactNode, action: () => void) => (
        // Keep the text selected in the editor while a toolbar button is pressed.
        <button type="button" key={label} title={label} aria-label={label} className="compose-tool" onMouseDown={e => e.preventDefault()} onClick={action}>{icon}</button>
    );

    return (
        <section className={`compose-modal${fullscreen ? ' compose-modal--fullscreen' : ''}`} role="dialog" aria-label={title}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !sending) { e.preventDefault(); void handleSend(); } }}>
            <header className="compose-header">
                <h2>{title}</h2>
                <button className="mc-icon mc-quiet compose-expand" onClick={() => setFullscreen(!fullscreen)} title={t(fullscreen ? 'compose.restore' : 'compose.fullscreen')} aria-label={t(fullscreen ? 'compose.restore' : 'compose.fullscreen')}>
                    {fullscreen ? <FiMinimize2 /> : <FiMaximize2 />}
                </button>
                <button className="mc-icon mc-quiet" onClick={onClose} title={t('app.close')} aria-label={t('app.close')}><FiX /></button>
            </header>

            <div className="compose-fields">
                <div className="compose-field">
                    <label htmlFor="compose-to">{t('compose.to')}</label>
                    <input id="compose-to" type="text" autoFocus={!to} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
                    <button type="button" className="compose-copy" aria-expanded={showCc} onClick={() => setShowCc(!showCc)}>{t('compose.cc')}</button>
                    <button type="button" className="compose-copy" aria-expanded={showBcc} onClick={() => setShowBcc(!showBcc)}>{t('compose.bcc')}</button>
                </div>
                {showCc && <div className="compose-field">
                    <label htmlFor="compose-cc">{t('compose.cc')}</label>
                    <input id="compose-cc" type="text" value={cc} onChange={(e) => setCc(e.target.value)} />
                </div>}
                {showBcc && <div className="compose-field">
                    <label htmlFor="compose-bcc">{t('compose.bcc')}</label>
                    <input id="compose-bcc" type="text" value={bcc} onChange={(e) => setBcc(e.target.value)} />
                </div>}
                <div className="compose-field compose-field--subject">
                    <label htmlFor="compose-subject" className="mc-sr">{t('compose.subject')}</label>
                    <input id="compose-subject" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t('compose.subject')} />
                </div>
            </div>

            <div className="compose-body">
                <div
                    ref={editorRef}
                    className="compose-editor"
                    contentEditable
                    suppressContentEditableWarning
                    role="textbox"
                    aria-multiline="true"
                    aria-label={t('mail.body')}
                    data-placeholder={t('compose.placeholder')}
                    style={{ fontFamily: font, fontSize: fontSize + 'px' }}
                />
            </div>

            {link !== null && <form className="compose-link" onSubmit={e => { e.preventDefault(); applyLink(); }}>
                <FiLink aria-hidden="true" />
                <input autoFocus type="text" aria-label={l('Link address','Indirizzo del link','Linkadresse')} placeholder="https://example.com" value={link} onChange={e => setLink(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Escape') { setLink(null); restoreSelection(); } }} />
                <button className="mc-icon mc-quiet" title={l('Insert link','Inserisci link','Link einfügen')} aria-label={l('Insert link','Inserisci link','Link einfügen')}><FiCheck /></button>
            </form>}

            <div className="compose-toolbar" role="group" aria-label={l('Formatting','Formattazione','Formatierung')}>
                <select onFocus={saveSelection} value={font} onChange={(e) => handleFontChange(e.target.value)} title={l('Font','Carattere','Schriftart')} aria-label={l('Font','Carattere','Schriftart')}>
                    {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
                </select>
                <select onFocus={saveSelection} value={fontSize} onChange={(e) => handleFontSizeChange(e.target.value)} title={l('Font size','Dimensione','Schriftgröße')} aria-label={l('Font size','Dimensione','Schriftgröße')}>
                    {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <span className="compose-tools">
                    {tool(t('compose.bold'), <FiBold />, () => exec('bold'))}
                    {tool(t('compose.italic'), <FiItalic />, () => exec('italic'))}
                    {tool(t('compose.underline'), <FiUnderline />, () => exec('underline'))}
                    {tool(l('Strikethrough','Barrato','Durchgestrichen'), <MdFormatStrikethrough />, () => exec('strikeThrough'))}
                    <label className="compose-tool compose-color" title={l('Text color','Colore testo','Textfarbe')} onMouseDown={saveSelection}>
                        <MdFormatColorText aria-hidden="true" />
                        <input type="color" aria-label={l('Text color','Colore testo','Textfarbe')} onFocus={saveSelection} onChange={e => { const color = e.target.value; restoreSelection(); exec('foreColor', color); }} />
                    </label>
                </span>
                <span className="compose-tools">
                    {tool(t('compose.bullets'), <FiList />, () => exec('insertUnorderedList'))}
                    {tool(t('compose.numbered'), <MdFormatListNumbered />, () => exec('insertOrderedList'))}
                    {tool(l('Add link','Aggiungi link','Link hinzufügen'), <FiLink />, () => { saveSelection(); setLink(''); })}
                    {tool(l('Horizontal rule','Linea orizzontale','Trennlinie'), <FiMinus />, () => exec('insertHorizontalRule'))}
                </span>
                <span className="compose-tools">
                    {tool(l('Align left','Allinea a sinistra','Linksbündig'), <FiAlignLeft />, () => exec('justifyLeft'))}
                    {tool(l('Align center','Centra','Zentriert'), <FiAlignCenter />, () => exec('justifyCenter'))}
                    {tool(l('Align right','Allinea a destra','Rechtsbündig'), <FiAlignRight />, () => exec('justifyRight'))}
                </span>
            </div>

            <footer className="compose-footer">
                <button className="mc-btn mc-primary compose-send" onClick={handleSend} disabled={sending} title="Ctrl/⌘ + Enter">
                    <FiSend aria-hidden="true" />{t(sending ? 'compose.sending' : 'compose.send')}
                </button>
                <button className="mc-btn mc-quiet" onClick={onClose} disabled={sending}>{t('compose.discard')}</button>
            </footer>
        </section>
    );
};

export default ComposeEmailComponent;
