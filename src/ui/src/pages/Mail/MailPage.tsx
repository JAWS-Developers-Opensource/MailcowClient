import React, { useState, useEffect, useMemo, useRef } from 'react';
import SelectedEmail from '../../components/email/SelectedEmailComponent';
import ComposeEmailComponent from '../../components/email/ComposeEmailComponent';
import './MailPage.css';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ImapEmail, MailAttachment, MailFolder } from '../../types/mail.types';
import { FiRefreshCw, FiEdit, FiChevronRight, FiChevronDown, FiMail, FiFolder, FiArrowLeft, FiTrash2, FiInbox, FiFileText, FiArchive, FiAlertCircle, FiSend, FiDownload, FiFlag } from 'react-icons/fi';
import { useAuth } from '../../contexts/AuthContext';
import { useLocation } from 'react-router-dom';
import MailSearch from './MailSearch';
import PaneSeparator from './PaneSeparator';
import { usePaneWidth } from './usePaneWidth';
import { useMailbox } from './useMailbox';
import { threadMessages, messageDate, senderName, humanSize } from '../../components/email/messagePresentation';
import DesktopDialog from '../../components/frame/DesktopDialog';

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
        <ul className="folder-tree" style={{ paddingLeft: depth === 0 ? 0 : 12 }}>
            {nodes.map((node) => {
                const hasChildren = node.children.length > 0;
                const isOpen = open[node.name] ?? depth === 0;
                const isSelected = selected === node.name;
                const Icon = node.role ? ({inbox:FiInbox,sent:FiSend,drafts:FiFileText,trash:FiTrash2,junk:FiAlertCircle,archive:FiArchive})[node.role] : FiFolder;
                return (
                    <li key={node.name}>
                        <div className={`folder-item${isSelected ? ' folder-item--active' : ''}`}>
                            {hasChildren ? (
                                <button className="folder-expand-btn" aria-expanded={isOpen} aria-label={node.label} onClick={() => setOpen(prev => ({...prev,[node.name]:!isOpen}))}>
                                    {isOpen ? <FiChevronDown size={10} /> : <FiChevronRight size={10} />}
                                </button>
                            ) : (
                                <span className="folder-expand-placeholder" />
                            )}
                            <button className="folder-open" disabled={!node.selectable} aria-current={isSelected ? 'page' : undefined} onClick={() => onSelect(node.name)}><Icon aria-hidden="true"/><span className="folder-label">{node.label}</span></button>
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
    const folderPane=usePaneWidth('mc_folder_width',204,145,320);
    const listPane=usePaneWidth('mc_list_width',312,220,460);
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

    return (
        <div className={`mail-workspace${selectedUid ? ' has-reader' : ''}${folderOpen ? ' show-folders' : ''}`} style={{'--folder-width':`${folderPane.width}px`,'--list-width':`${listPane.width}px`} as React.CSSProperties}>
            <header className="mail-workspace-header">
                <div className="mail-heading"><span className="workspace-eyebrow">Mailcow · {t('app.workspace')}</span><h1>{t('nav.mail')}</h1></div>
                <MailSearch key={selectedFolder} onSearch={box.setSearch} />
                <button className="mc-btn mc-primary mobile-compose" onClick={() => setShowCompose(true)}><FiEdit />{t('mail.compose')}</button>
            </header>
            {offline && <div role="status" className="mail-status">{t('mail.offline')}</div>}
            {(box.actionErr || attachmentError) && <div role="alert" className="mc-error">{t('mail.actionError')}</div>}
            <div className="mail-page">
            {/* ── Folder sidebar ─────────────────────────────────── */}
            <aside className="mail-folders" id="mail-folders" aria-label={t('mail.folders')}>
                <div className="folder-account"><span className="mc-avatar">{accountEmail.charAt(0).toUpperCase()}</span><strong title={accountEmail}>{accountEmail}</strong></div>
                <div className="mail-compose-area">
                    <button className="compose-btn" onClick={() => setShowCompose(true)}>
                        <FiEdit size={13} /> {t('mail.compose')}
                    </button>
                </div>
                <div className="folder-section-label">{t('mail.folders')}</div>
                <div className="folder-tree-scroll">
                    {box.folderErr && <div className="mc-error" role="alert">{t('mail.folderError')} <button className="mc-btn" onClick={box.refresh}>{t('app.retry')}</button></div>}
                    <FolderTree
                        nodes={folderTree}
                        selected={selectedFolder}
                        onSelect={handleFolderChange}
                    />
                </div>
            </aside>
            <PaneSeparator label={t('mail.foldersWidth')} controls="mail-folders" {...folderPane} />

            {/* ── Email list ─────────────────────────────────────── */}
            <section className="email-list-container" id="mail-list" aria-label={t('mail.messagesLabel')} onScroll={handleScroll}>
                <div className="email-list-toolbar">
                    <button className="mc-icon mobile-folders" aria-expanded={folderOpen} aria-controls="mail-folders" aria-label={t('mail.folders')} onClick={() => setFolderOpen(!folderOpen)}><FiFolder /></button>
                    <h2 className="email-list-folder-name">{folderLabel}</h2>
                    <button className="mc-icon mc-quiet" onClick={handleRefresh} title={t('mail.refresh')} aria-label={t('mail.refresh')}>
                        <FiRefreshCw size={13} className={emailsLoading ? 'spin' : ''} />
                    </button>
                </div>
                {box.listErr && <div role="alert" className="mc-error">{t('mail.listError')} <button className="mc-btn" onClick={() => void box.load(box.next)}>{t('app.retry')}</button></div>}
                {emailsLoading && !emails.length ? (
                    <div role="status" className="email-list-loading">{t('mail.loadingEmails')}</div>
                ) : !emails.length && (box.listErr || box.next) ? null : !emails.length && Object.keys(box.search).length ? (
                    <p className="email-list-empty">{t('mail.noResults')}</p>
                ) : (
                    <ConversationList
                        conversations={conversations}
                        selectedUid={selectedUid}
                        onSelectEmail={handleSelectEmail}
                        onDeleteEmail={handleDeleteEmail}
                    />
                )}
                {emailsLoading && emails.length > 0 && (
                    <div role="status" className="email-list-loading-more">{t('mail.loadingMore')}</div>
                )}
                {box.next && !emailsLoading && !box.listErr && <button className="mc-btn mail-load-more" onClick={() => void box.load(box.next)}>{t('mail.more')}</button>}
            </section>
            <PaneSeparator label={t('mail.listWidth')} controls="mail-list" {...listPane} />

            {/* ── Email body ─────────────────────────────────────── */}
            <div className="selected-email-container" ref={reader} role="region" aria-label={t('mail.reader')} tabIndex={-1}>
                {selectedUid && <div className="reader-meta">
                    <button className="mc-btn mc-quiet reader-back" onClick={() => {
                        box.clear(); document.querySelector<HTMLElement>(`[data-message-uid="${selectedUid}"]`)?.focus();
                    }}><FiArrowLeft/>{t('mail.back')}</button>
                    {selectedMessage && <button className="mc-icon mc-quiet" aria-label={t(selectedMessage.flags.includes('\\Flagged') ? 'mail.unflag':'mail.flag')} onClick={() => void box.mutate(selectedUid,'flagged',!selectedMessage.flags.includes('\\Flagged'))}><FiFlag /></button>}
                </div>}
                {box.bodyErr && box.selection ? <div role="alert" className="mc-error">{t('mail.bodyError')} <button className="mc-btn" onClick={() => void box.read(box.selection!)}>{t('app.retry')}</button></div> : selectedEmailBody ? (<>
                    <div className="reader-envelope">
                        <strong>{senderName(selectedEmailBody.from || '')}</strong>
                        <span>{selectedEmailBody.from}</span><span>{t('mail.to')}: {selectedEmailBody.to}</span>
                        {selectedEmailBody.cc && <span>{t('compose.cc')}: {selectedEmailBody.cc}</span>}
                        {selectedEmailBody.date && <time dateTime={selectedEmailBody.date}>{messageDate(selectedEmailBody.date,language,true)}</time>}
                    </div>
                    {!!selectedEmailBody.attachments?.length && <div className="reader-attachments" aria-label={t('mail.attachments')}>{selectedEmailBody.attachments.map(item =>
                        <button key={item.id} className="mc-btn" onClick={() => void saveAttachment(item)} title={t('mail.saveAttachment')}><FiDownload />{item.filename} · {humanSize(item.size,language)}</button>)}</div>}
                    <SelectedEmail
                        key={`${selectedFolder}:${selectedUid}`}
                        email={selectedEmailBody}
                        folder={selectedFolder}
                        mailbox={accountEmail}
                        host={accountHost}
                        folders={folders}
                        onDelete={selectedUid !== undefined
                            ? () => handleDeleteEmail({ uid: selectedUid })
                            : undefined}
                        onMove={selectedUid !== undefined
                            ? (toFolder) => handleMoveEmail(selectedUid, toFolder)
                            : undefined}
                        onMarkUnread={selectedUid !== undefined
                            ? () => handleMarkUnread(selectedUid)
                            : undefined}
                    /></>
                ) : selectedUid ? <p role="status" className="email-list-loading">{t('mail.loadingEmails')}</p> : (
                    <div className="no-email-div">
                        <div className="no-email-placeholder">
                            <span className="no-email-icon"><FiMail aria-hidden="true"/></span>
                            <p>{t('mail.noEmailSelected')}</p>
                            <small>{t('mail.readerHint')}</small>
                        </div>
                    </div>
                )}
            </div>
            </div>

            {showCompose && (
                <ComposeEmailComponent account={{ email: accountEmail, host: accountHost }} onClose={() => setShowCompose(false)} />
            )}
            {confirmUid !== undefined && <DesktopDialog label={t('mail.permanent')} onCancel={() => setConfirmUid(undefined)}>
                <header className="mc-dialog-head"><h2>{t('mail.permanent')}</h2></header>
                <p className="delete-warning">{t('mail.cannotUndo')}</p><footer className="mc-dialog-foot">
                    <button className="mc-btn" onClick={() => setConfirmUid(undefined)}>{t('app.cancel')}</button>
                    <button className="mc-btn mc-danger" onClick={() => {void box.mutate(confirmUid,'trash',true);setConfirmUid(undefined);}}>{t('mail.delete')}</button>
                </footer>
            </DesktopDialog>}
        </div>
    );
};

// ── Conversation list component ───────────────────────────────────────────────
const ConversationList: React.FC<{
    conversations: Conversation[];
    selectedUid?: number;
    onSelectEmail: (email: ImapEmail) => void;
    onDeleteEmail: (email: ImapEmail) => void;
}> = ({ conversations, selectedUid, onSelectEmail, onDeleteEmail }) => {
    const { t,language } = useLanguage();
    const [expandedConv, setExpandedConv] = useState<Set<string>>(new Set());

    if (!conversations.length) {
        return <div className="email-list-empty">{t('mail.noMessages')}</div>;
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
                            <div className="email-content">
                                <div className="email-header">
                                    <div className="email-header-left">
                                        <h4 className={isUnread ? 'email-subject-unread' : ''}>{conv.subject || t('mail.noSubject')}</h4>
                                        <p className="email-from">
                                            {conv.messages.length > 1
                                                ? `${conv.messages.length} ${t('mail.messages')} · ${conv.latest.from}`
                                                : conv.latest.from}
                                        </p>
                                    </div>
                                    <div className="email-header-right">
                                        <small>{messageDate(conv.latest.date,language)}</small>
                                        {isUnread && <span className="unread-dot" aria-label={t('mail.unread')} />}
                                        {conv.messages.length > 1 && (
                                            <span className="conv-count">{conv.messages.length}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </button>
                        {isSingle && <div className="email-actions">
                                <button
                                    className="action-delete"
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
                                <div className="email-content">
                                    <div className="email-header">
                                        <div className="email-header-left">
                                            <p className="email-from" style={{ fontWeight: !msg.flags.includes('\\Seen') ? 700 : 400 }}>{msg.from}</p>
                                        </div>
                                        <div className="email-header-right">
                                            <small>{messageDate(msg.date,language)}</small>
                                            {!msg.flags.includes('\\Seen') && <span className="unread-dot" />}
                                        </div>
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                );
            })}
        </div>
    );
};

export default MailPage;
