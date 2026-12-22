import React, { useState, useEffect, useMemo, useRef } from 'react';
import SelectedEmail from '../../components/email/SelectedEmailComponent';
import ComposeEmailComponent from '../../components/email/ComposeEmailComponent';
import './MailPage.css';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ImapEmail, MailAttachment, MailFolder } from '../../types/mail.types';
import { FaFlag } from 'react-icons/fa';
import { FiRefreshCw, FiEdit, FiChevronRight, FiChevronDown, FiFolder, FiArrowLeft, FiTrash2, FiInbox, FiFileText, FiArchive, FiAlertCircle, FiSend, FiPaperclip } from 'react-icons/fi';
import { useAuth } from '../../contexts/AuthContext';
import { useLocation } from 'react-router-dom';
import MailSearch from './MailSearch';
import PaneSeparator, { usePaneWidth } from './PaneSeparator';
import { useMailbox } from './useMailbox';
import { threadMessages, messageDate, senderName, humanSize } from '../../components/email/messagePresentation';
import DesktopDialog from '../../components/frame/DesktopDialog';
import Avatar from '../../components/frame/Avatar';
import logo from '../../../images/desktopIcon.png';

// ── Folder tree helpers ───────────────────────────────────────────────────────
type FolderNode = { name: string; label: string; role?:MailFolder['role']; selectable:boolean; children: FolderNode[] };

function buildFolderTree(folders: MailFolder[], t:(key:string)=>string): FolderNode[] {
    const root: FolderNode[] = [];
    const nodeMap = new Map<string, FolderNode>();

    const pinOrder = (f: string) => {
        const n = f.toLowerCase();
        if (n === 'inbox')                            return 0;
        if (n.includes('sent'))                       return 1;
        if (n.includes('draft'))                      return 2;
        if (n.includes('trash') || n.includes('del')) return 3;
        if (n.includes('spam') || n.includes('junk')) return 4;
        if (n.includes('archive'))                    return 5;
        return 99;
    };

    const sorted = [...folders].sort((a,b) => pinOrder(a.role || '') - pinOrder(b.role || '') || a.path.localeCompare(b.path));
    for (const entry of sorted) {
        const sep=entry.delimiter;
        const parts = sep ? entry.path.split(sep) : [entry.path];
        let parentList = root;
        let currentPath = '';
        for (let i = 0; i < parts.length; i++) {
            currentPath = currentPath ? `${currentPath}${sep}${parts[i]}` : parts[i];
            if (!nodeMap.has(currentPath)) {
                const node: FolderNode = { name: currentPath, label: parts[i], selectable:false, children: [] };
                nodeMap.set(currentPath, node);
                parentList.push(node);
            }
            const node=nodeMap.get(currentPath)!;
            if (i === parts.length - 1) {
                node.role=entry.role; node.selectable=true; node.label=entry.role ? t(`mail.${entry.role}`) : entry.name;
            }
            parentList = node.children;
        }
    }
    return root;
}

// ── Conversation grouping ─────────────────────────────────────────────────────
type Conversation = {
    id: string;
    subject: string;
    latest: ImapEmail;
    messages: ImapEmail[];
    unreadCount: number;
};

function groupIntoConversations(emails: ImapEmail[]): Conversation[] {
    return threadMessages(emails).map(messages => ({
        id:String(messages[0].uid), subject:messages[0].subject, latest:messages[0], messages,
        unreadCount:messages.filter(m => !m.flags.includes('\\Seen')).length,
    }));
}

// ── Folder tree component ─────────────────────────────────────────────────────
const FolderTree: React.FC<{
    nodes: FolderNode[];
    selected: string;
    onSelect: (name: string) => void;
    depth?: number;
}> = ({ nodes, selected, onSelect, depth = 0 }) => {
    const [open, setOpen] = useState<Record<string, boolean>>(() => {
        const init: Record<string, boolean> = {};
        if (depth === 0) nodes.forEach((n) => { init[n.name] = true; });
        return init;
    });

    return (
        <ul className="folder-tree" style={{ paddingLeft: depth === 0 ? 0 : 14 }}>
            {nodes.map((node) => {
                const hasChildren = node.children.length > 0;
                const isOpen = open[node.name] ?? depth === 0;
                const isSelected = selected === node.name;
                const Icon = node.role ? ({inbox:FiInbox,sent:FiSend,drafts:FiFileText,trash:FiTrash2,junk:FiAlertCircle,archive:FiArchive})[node.role] : FiFolder;
                return (
                    <li key={node.name}>
                        <div className="folder-item">
                            <button className={`mc-nav-item${isSelected ? ' mc-nav-item--active' : ''}`} disabled={!node.selectable} aria-current={isSelected ? 'page' : undefined} onClick={() => onSelect(node.name)}><Icon aria-hidden="true"/><span>{node.label}</span></button>
                            {hasChildren && (
                                <button className="folder-expand-btn" aria-expanded={isOpen} aria-label={node.label} onClick={() => setOpen(prev => ({...prev,[node.name]:!isOpen}))}>
                                    {isOpen ? <FiChevronDown /> : <FiChevronRight />}
                                </button>
                            )}
                        </div>
                        {hasChildren && isOpen && (
                            <FolderTree nodes={node.children} selected={selected} onSelect={onSelect} depth={depth + 1} />
                        )}
                    </li>
                );
            })}
        </ul>
    );
};

// ── MailPage ──────────────────────────────────────────────────────────────────
const MailPage: React.FC = () => {
    const { t,language } = useLanguage();
    const { account } = useAuth();
    const accountEmail = account?.email || '', accountHost = account?.host || '';
    const box = useMailbox({email:accountEmail,host:accountHost});
    const { folder:selectedFolder, messages:emails, body:selectedEmailBody, busy:emailsLoading } = box;
    const selectedUid = box.selection?.uid;
    const [showCompose,setShowCompose] = useState(false);
    const [confirmUid,setConfirmUid] = useState<number>();
    const [folderOpen,setFolderOpen] = useState(false);
    const [attachmentError,setAttachmentError] = useState(false);
    const [offline,setOffline] = useState(!navigator.onLine);
    const folders = useMemo(() => box.folders.map(f => f.path),[box.folders]);
    const currentFolder = box.folders.find(f => f.path === selectedFolder);
    const folderTree = useMemo(() => buildFolderTree(box.folders,t), [box.folders,t]);
    const conversations = useMemo(() => groupIntoConversations(emails), [emails]);
    const folderPane=usePaneWidth('mc_folder_width',212,160,320);
    const listPane=usePaneWidth('mc_list_width',340,260,480);
    const location=useLocation();
    const handledLocation=useRef('');
    const reader=useRef<HTMLDivElement>(null);
    useEffect(() => {
        const change = () => setOffline(!navigator.onLine);
        window.addEventListener('online',change); window.addEventListener('offline',change);
        return () => { window.removeEventListener('online',change); window.removeEventListener('offline',change); };
    },[]);
    useEffect(() => {
        if (!account || !location.state?.notification || handledLocation.current === location.key) return;
        if (selectedFolder !== 'INBOX' || Object.keys(box.search).length) { box.choose('INBOX'); return; }
        handledLocation.current=location.key;
        const uid=Number(new URLSearchParams(location.search).get('uid'));
        if (Number.isSafeInteger(uid) && uid > 0) void box.read({folder:'INBOX',uid});
    },[account,box,selectedFolder,location]);
    useEffect(() => { if (selectedUid) reader.current?.focus(); setAttachmentError(false); },[selectedUid]);

    const folderLabel = currentFolder?.role ? t(`mail.${currentFolder.role}`) : currentFolder?.name || (selectedFolder === 'INBOX' ? t('mail.inbox') : selectedFolder);

    const saveAttachment = async (item:MailAttachment) => {
        setAttachmentError(false);
        try {
            const result=await window.electron.mail.saveAttachment({account:{email:accountEmail,host:accountHost},id:item.id});
            if (!result.success && !result.canceled) throw new Error();
        } catch { setAttachmentError(true); }
    };

    // ── Select email ──────────────────────────────────────────────────────────
    const handleSelectEmail = (email: ImapEmail) => box.read({uid:email.uid,folder:email.folder,uidValidity:email.uidValidity || box.validity.current});

    // ── Delete email ──────────────────────────────────────────────────────────
    const handleDeleteEmail = (email:Pick<ImapEmail,'uid'>) => {
        if (currentFolder?.role === 'trash') setConfirmUid(email.uid);
        else void box.mutate(email.uid,'trash');
    };

    // ── Move email ────────────────────────────────────────────────────────────
    const handleMoveEmail = (uid:number,toFolder:string) => box.mutate(uid,'move',toFolder);

    // ── Mark unread ───────────────────────────────────────────────────────────
    const handleMarkUnread = (uid:number) => box.mutate(uid,'seen',false);

    // ── Folder change ─────────────────────────────────────────────────────────
    const handleFolderChange = (folder: string) => {
        box.choose(folder); setFolderOpen(false);
    };

    const selectedMessage = emails.find(m => m.uid === selectedUid);

    // ── Infinite scroll ───────────────────────────────────────────────────────
    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop <= el.clientHeight + 60 && box.next && !emailsLoading && !box.listErr) void box.load(box.next);
    };

    const handleRefresh = box.refresh;

    const isFlagged = !!selectedMessage?.flags.includes('\\Flagged');
    const backButton = <button className="mc-icon mc-quiet reader-back" aria-label={t('mail.back')} title={t('mail.back')} onClick={() => {
        box.clear(); document.querySelector<HTMLElement>(`[data-message-uid="${selectedUid}"]`)?.focus();
    }}><FiArrowLeft/></button>;

    return (
        <div className={`mc-workspace mail-workspace${selectedUid ? ' has-reader' : ''}${folderOpen ? ' show-folders' : ''}`} style={{'--folder-width':`${folderPane.width}px`,'--list-width':`${listPane.width}px`} as React.CSSProperties}>
            {/* ── Folder sidebar ─────────────────────────────────── */}
            <aside className="mc-pane mail-folders" id="mail-folders" aria-label={t('mail.folders')}>
                <button className="mc-btn mc-primary mc-pane-primary" onClick={() => setShowCompose(true)}><FiEdit aria-hidden="true"/>{t('mail.compose')}</button>
                <h2 className="mc-pane-title" title={accountEmail}>{accountEmail}</h2>
                {box.folderErr && <div className="mc-error" role="alert">{t('mail.folderError')} <button className="mc-btn" onClick={box.refresh}>{t('app.retry')}</button></div>}
                <FolderTree nodes={folderTree} selected={selectedFolder} onSelect={handleFolderChange} />
            </aside>
            <PaneSeparator label={t('mail.foldersWidth')} controls="mail-folders" {...folderPane} />

            <div className="mc-sheet mail-sheet">
            {/* ── Email list ─────────────────────────────────────── */}
            <section className="email-list-container" id="mail-list" aria-label={t('mail.messagesLabel')}>
                <header className="email-list-head">
                    <div className="email-list-toolbar">
                        <button className="mc-icon mc-quiet mobile-folders" aria-expanded={folderOpen} aria-controls="mail-folders" aria-label={t('mail.folders')} onClick={() => setFolderOpen(!folderOpen)}><FiFolder /></button>
                        <h1>{folderLabel}</h1>
                        <button className="mc-icon mc-quiet" onClick={handleRefresh} title={t('mail.refresh')} aria-label={t('mail.refresh')}>
                            <FiRefreshCw className={emailsLoading ? 'spin' : ''} />
                        </button>
                        <button className="mc-icon mc-btn mc-primary mobile-compose" aria-label={t('mail.compose')} onClick={() => setShowCompose(true)}><FiEdit /></button>
                    </div>
                    <MailSearch key={selectedFolder} onSearch={box.setSearch} />
                </header>
                {offline && <div role="status" className="mail-status">{t('mail.offline')}</div>}
                {(box.actionErr || attachmentError) && <div role="alert" className="mc-error mail-alert">{t('mail.actionError')}</div>}
                {box.listErr && <div role="alert" className="mc-error mail-alert">{t('mail.listError')} <button className="mc-btn" onClick={() => void box.load(box.next)}>{t('app.retry')}</button></div>}
                <div className="email-list-scroll" onScroll={handleScroll}>
                {emailsLoading && !emails.length ? (
                    <div role="status" className="email-list-skeleton"><span className="mc-sr">{t('mail.loadingEmails')}</span>{[0,1,2,3,4].map(i => <i key={i}/>)}</div>
                ) : !emails.length && (box.listErr || box.next) ? null : !emails.length && Object.keys(box.search).length ? (
                    <p className="email-list-note">{t('mail.noResults')}</p>
                ) : (
                    <ConversationList
                        conversations={conversations}
                        selectedUid={selectedUid}
                        onSelectEmail={handleSelectEmail}
                        onDeleteEmail={handleDeleteEmail}
                    />
                )}
                {emailsLoading && emails.length > 0 && (
                    <div role="status" className="email-list-note">{t('mail.loadingMore')}</div>
                )}
                {box.next && !emailsLoading && !box.listErr && <button className="mc-btn mail-load-more" onClick={() => void box.load(box.next)}>{t('mail.more')}</button>}
                </div>
            </section>
            <PaneSeparator label={t('mail.listWidth')} controls="mail-list" {...listPane} />

            {/* ── Email body ─────────────────────────────────────── */}
            <div className="selected-email-container" ref={reader} role="region" aria-label={t('mail.reader')} tabIndex={-1}>
                {box.bodyErr && box.selection ? <><div className="reader-toolbar">{backButton}</div><div role="alert" className="mc-error mail-alert">{t('mail.bodyError')} <button className="mc-btn" onClick={() => void box.read(box.selection!)}>{t('app.retry')}</button></div></> : selectedEmailBody ? (<>
                    <SelectedEmail
                        key={`${selectedFolder}:${selectedUid}`}
                        email={selectedEmailBody}
                        leading={backButton}
                        folder={selectedFolder}
                        mailbox={accountEmail}
                        host={accountHost}
                        folders={folders}
                        flagged={isFlagged}
                        onFlag={selectedMessage && selectedUid !== undefined
                            ? () => void box.mutate(selectedUid,'flagged',!isFlagged)
                            : undefined}
                        onDelete={selectedUid !== undefined
                            ? () => handleDeleteEmail({ uid: selectedUid })
                            : undefined}
                        onMove={selectedUid !== undefined
                            ? (toFolder) => handleMoveEmail(selectedUid, toFolder)
                            : undefined}
                        onMarkUnread={selectedUid !== undefined
                            ? () => handleMarkUnread(selectedUid)
                            : undefined}
                    />
                    {!!selectedEmailBody.attachments?.length && <div className="reader-attachments" role="group" aria-label={t('mail.attachments')}>{selectedEmailBody.attachments.map(item =>
                        <button key={item.id} className="mc-btn" onClick={() => void saveAttachment(item)} title={t('mail.saveAttachment')}><FiPaperclip aria-hidden="true"/><span>{item.filename}</span><small>{humanSize(item.size,language)}</small></button>)}</div>}
                    </>
                ) : selectedUid ? <><div className="reader-toolbar">{backButton}</div><p role="status" className="email-list-note">{t('mail.loadingEmails')}</p></> : (
                    <div className="mc-empty">
                        <img src={logo} alt="" />
                        <p>{t('mail.noEmailSelected')}</p>
                        <small>{t('mail.readerHint')}</small>
                    </div>
                )}
            </div>
            </div>

            {showCompose && (
                <ComposeEmailComponent account={{ email: accountEmail, host: accountHost }} onClose={() => setShowCompose(false)} />
            )}
            {confirmUid !== undefined && <DesktopDialog label={t('mail.permanent')} onCancel={() => setConfirmUid(undefined)}>
                <header className="mc-dialog-head"><h2>{t('mail.permanent')}</h2></header>
                <div className="mc-dialog-body"><p>{t('mail.cannotUndo')}</p></div><footer className="mc-dialog-foot">
                    <button className="mc-btn" onClick={() => setConfirmUid(undefined)}>{t('app.cancel')}</button>
                    <button className="mc-btn mc-danger" onClick={() => {void box.mutate(confirmUid,'trash',true);setConfirmUid(undefined);}}>{t('mail.delete')}</button>
                </footer>
            </DesktopDialog>}
        </div>
    );
};

// ── Message row ───────────────────────────────────────────────────────────────
const MessageRow = ({ message, unread, flagged, count = 1, nested = false }: { message: ImapEmail; unread: boolean; flagged: boolean; count?: number; nested?: boolean }) => {
    const { t,language } = useLanguage();
    const sender = senderName(message.from) || t('mail.unknown');
    return <>
        <Avatar name={sender} size={nested ? 28 : 38} />
        <span className="email-content">
            <span className="email-line">
                <span className="email-from">{sender}</span>
                {count > 1 && <span className="conv-count">{count}<span className="mc-sr"> {t('mail.messages')}</span></span>}
                <time dateTime={message.date}>{messageDate(message.date,language)}</time>
            </span>
            {!nested && <span className="email-line">
                <span className="email-subject">{message.subject || t('mail.noSubject')}</span>
                {flagged && <span className="email-flag"><FaFlag aria-hidden="true"/><span className="mc-sr">{t('mail.flagged')}</span></span>}
            </span>}
        </span>
        {unread && <span className="unread-dot"><span className="mc-sr">{t('mail.unread')}</span></span>}
    </>;
};

// ── Conversation list component ───────────────────────────────────────────────
const ConversationList: React.FC<{
    conversations: Conversation[];
    selectedUid?: number;
    onSelectEmail: (email: ImapEmail) => void;
    onDeleteEmail: (email: ImapEmail) => void;
}> = ({ conversations, selectedUid, onSelectEmail, onDeleteEmail }) => {
    const { t } = useLanguage();
    const [expandedConv, setExpandedConv] = useState<Set<string>>(new Set());

    if (!conversations.length) {
        return <div className="mc-empty"><p>{t('mail.noMessages')}</p><small>{t('mail.emptyHint')}</small></div>;
    }

    return (
        <div className="email-list">
            {conversations.map((conv) => {
                const isExpanded = expandedConv.has(conv.id);
                const isSingle   = conv.messages.length === 1;
                const isSelected = conv.latest.uid === selectedUid || conv.messages.some((m) => m.uid === selectedUid);
                const isUnread   = conv.unreadCount > 0;

                return (
                    <div key={conv.id} className="conversation-group">
                        {/* Conversation header */}
                        <button
                            className={`email-item${isSelected ? ' email-item--selected' : ''}${isUnread ? ' email-item--unread' : ''}`}
                            data-message-uid={conv.latest.uid}
                            aria-expanded={isSingle ? undefined : isExpanded}
                            aria-current={isSelected ? 'true' : undefined}
                            onClick={() => {
                                if (isSingle) {
                                    onSelectEmail(conv.latest);
                                } else {
                                    setExpandedConv((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(conv.id)) next.delete(conv.id);
                                        else next.add(conv.id);
                                        return next;
                                    });
                                }
                            }}
                        >
                            <MessageRow message={conv.latest} unread={isUnread} flagged={conv.messages.some(m => m.flags.includes('\\Flagged'))} count={conv.messages.length} />
                        </button>
                        {isSingle && <div className="email-actions">
                                <button
                                    className="mc-icon mc-danger"
                                    title={t('mail.delete')}
                                    aria-label={t('mail.delete')}
                                    onClick={(e) => { e.stopPropagation(); onDeleteEmail(conv.latest); }}
                                >
                                    <FiTrash2 aria-hidden="true"/>
                                </button>
                        </div>}

                        {/* Expanded conversation messages */}
                        {!isSingle && isExpanded && conv.messages.map((msg) => (
                            <button
                                key={msg.uid}
                                data-message-uid={msg.uid}
                                className={`email-item email-item--nested${msg.uid === selectedUid ? ' email-item--selected' : ''}${!msg.flags.includes('\\Seen') ? ' email-item--unread' : ''}`}
                                onClick={() => onSelectEmail(msg)}
                            >
                                <MessageRow message={msg} unread={!msg.flags.includes('\\Seen')} flagged={msg.flags.includes('\\Flagged')} nested />
                            </button>
                        ))}
                    </div>
                );
            })}
        </div>
    );
};

export default MailPage;
