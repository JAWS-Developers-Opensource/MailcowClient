import DOMPurify from 'dompurify';
import type { ComposeSeed, MailBody, MailMessage } from '../../types/mail.types';

const formatTags = ['p','br','div','span','b','strong','i','em','u','s','strike','ul','ol','li','blockquote','pre','code','hr','h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td','sub','sup'];

/** No URL-bearing attributes or embedded resources are allowed in either the reader or editor. */
export function formattedHtml(value: string) {
    return DOMPurify.sanitize(value, { ALLOWED_TAGS: formatTags, ALLOWED_ATTR: [], ALLOW_ARIA_ATTR: false, ALLOW_DATA_ATTR: false });
}
export function textHtml(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
}
export function senderName(from: string) {
    return from.replace(/\s*<[^>]+>\s*$/, '').trim().replace(/^"|"$/g, '') || from.replace(/[<>]/g, '').trim();
}
export function initials(name: string) {
    const words = name.split('@')[0].trim().split(/\s+/);
    return `${words[0]?.[0] ?? ''}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase() || '•';
}
export function humanSize(bytes: number, language: string) {
    const unit = bytes >= 1024 * 1024 ? 'megabyte' : bytes >= 1024 ? 'kilobyte' : 'byte';
    const size = unit === 'megabyte' ? bytes / 1048576 : unit === 'kilobyte' ? bytes / 1024 : bytes;
    return new Intl.NumberFormat(language, { style:'unit', unit, unitDisplay:'short', maximumFractionDigits:1 }).format(size);
}
export function messageDate(raw:string, language:string, full=false) {
    const date = new Date(raw);
    if (!Number.isFinite(date.valueOf())) return '';
    return new Intl.DateTimeFormat(language, full ? {dateStyle:'medium', timeStyle:'short'} :
        date.toDateString() === new Date().toDateString() ? {hour:'numeric',minute:'2-digit'} :
        {month:'short',day:'numeric', ...(date.getFullYear() !== new Date().getFullYear() ? {year:'numeric' as const} : {})}).format(date);
}
function addresses(header: string) {
    const result:string[] = [];
    let token = '', quote = false, escaped = false, angle = false;
    const add = () => {
        const address = (token.match(/<([^<>\r\n]+)>/)?.[1] ?? token).trim();
        if (address && !/[\r\n]/.test(address)) result.push(address);
        token = '';
    };
    for (const ch of header) {
        if (!escaped && ch === '"') quote = !quote;
        if (!quote && ch === '<') angle = true;
        if (!quote && ch === '>') angle = false;
        if ((ch === ',' || ch === ';') && !quote && !angle) add();
        else token += ch;
        escaped = !escaped && quote && ch === '\\';
    }
    add();
    return result;
}
export function responseSeed(kind: 'reply'|'replyAll'|'forward', mail: MailBody, own: string): ComposeSeed {
    const subject = mail.subject || '';
    if (kind === 'forward') {
        const summary = [mail.from, mail.date, subject].filter(Boolean).map(s => textHtml(s!)).join('<br>');
        return {subject: /^(fwd?|wg):/i.test(subject) ? subject : `Fwd: ${subject}`, isHtml:true,
            body:`<p><br></p><blockquote>${summary}<hr>${mail.bodyText ? textHtml(mail.bodyText) : formattedHtml(mail.bodyHtml || '')}</blockquote>`};
    }
    const seen = new Set([own.trim().toLowerCase()]);
    const fresh = (list: string[]) => list.filter(address => {
        const key = address.trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key); return true;
    });
    const from = addresses(mail.replyTo || mail.from || '');
    const to = fresh(from);
    if (kind === 'replyAll' || !to.length) to.push(...fresh(addresses(mail.to || '')));
    const cc = kind === 'replyAll' ? fresh(addresses(mail.cc || '')) : [];
    return {to:to.join(', '), cc:cc.join(', '), subject:/^(re|aw):/i.test(subject) ? subject : `Re: ${subject}`,
        inReplyTo:mail.messageId, references:[...new Set([...(mail.references || []), ...(mail.messageId ? [mail.messageId] : [])])].slice(-100)};
}

/** Thread only by mail identifiers; equal subjects alone do not imply a conversation. */
export function threadMessages(messages: MailMessage[]) {
    const parents = new Map<string,string>();
    function root(key:string) {
        let current = key;
        while (parents.has(current)) current = parents.get(current)!;
        if (current !== key) parents.set(key, current);
        return current;
    }
    const id = (m:MailMessage) => m.messageId || `uid:${m.uid}`;
    for (const m of messages) {
        const key = root(id(m));
        for (const ref of [...(m.references || []), m.inReplyTo].filter(Boolean)) {
            const parent = root(ref!);
            if (parent !== key) parents.set(parent, key);
        }
    }
    const groups = new Map<string, MailMessage[]>();
    for (const m of messages) {
        const key = root(id(m));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(m);
    }
    return [...groups.values()];
}
