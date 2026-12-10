import type { MailAttachment, MailBody, MailBridge, MailDraft, MailFolder, MailMessage, MessagesRequest } from '../electron/core/mail'
import { demoAccount } from './account'
import { checkConnection, unavailable } from './scenario'

const folders: MailFolder[] = [
    { path: 'INBOX', name: 'Inbox', role: 'inbox', delimiter: '/' },
    ...(['sent', 'archive', 'drafts', 'junk', 'trash'] as const).map(role => {
        const name = role[0].toUpperCase() + role.slice(1)
        return { path: name, name, role, delimiter: '/' }
    }),
]
const attachment: MailAttachment = {
    id: 'demo-attachment', filename: 'fictional-agenda.txt', contentType: 'text/plain', size: 128,
}

type Letter = MailMessage & { bodyText: string } & Pick<MailBody, 'bodyHtml' | 'attachments'>

function seedMessages(): Letter[] {
    return [
        ['Riley Chen <riley@demo.invalid>', 'A map for the spring walk', 'The fictional route starts at the library. Shall we meet there?', ''],
        ['Sam Rivera <sam@demo.invalid>', 'Notes from the studio', 'Here are the notes from our imaginary open studio.', '\\Seen'],
        ['Jo Ellis <jo@demo.invalid>', 'Community garden update', 'The sunflowers are ready for a fictional harvest.', '\\Flagged'],
    ].map(([from, subject, bodyText, flag], i) => ({
        uid: 103 - i, uidValidity: '1', from, subject, bodyText, to: demoAccount.email, folder: 'INBOX',
        date: `2026-03-${String(12 - i).padStart(2, '0')}T09:00:00Z`, flags: flag ? [flag] : [],
        messageId: `<letter-${103 - i}@demo.invalid>`,
    }))
}

export function createMail(): MailBridge {
    const messages = seedMessages()
    const drafts = new Map<string, MailDraft>()
    let uid = 104
    let draftNumber = 0
    function find({ folder, uids, uidValidity }: MessagesRequest) {
        checkConnection()
        const found = messages.filter(message => message.folder === folder && uids.includes(message.uid))
        if ((uidValidity && uidValidity !== '1') || found.length !== new Set(uids).size) throw new Error('Demo message not found.')
        return found
    }
    function folderPath(path?: string) {
        if (!folders.some(item => item.path === path) || !path) throw new Error('Demo folder not found.')
        return path
    }
    return {
        async folders() {
            checkConnection()
            return { success: true, folders: folders.map(item => item.path), details: structuredClone(folders) }
        },
        async list({ folder, beforeUid, limit = 50, search = {} }) {
            checkConnection()
            const all = messages.filter(item => item.folder === folderPath(folder))
            const includes = (value: string, query?: string) => !query || value.toLowerCase().includes(query.toLowerCase())
            const matches = all.filter(item => (!beforeUid || item.uid < beforeUid) &&
                includes(item.from, search.from) && includes(item.to, search.to) &&
                includes(item.subject, search.subject) && includes([item.from, item.to, item.subject, item.bodyText].join(' '), search.text) &&
                (!search.unread || !item.flags.includes('\\Seen')) && (!search.flagged || item.flags.includes('\\Flagged')) &&
                (!search.since || Date.parse(item.date) >= Date.parse(search.since)) &&
                (!search.before || Date.parse(item.date) < Date.parse(search.before))).sort((a, b) => b.uid - a.uid)
            const emails: MailMessage[] = structuredClone(matches.slice(0, limit))
            return { success: true, emails, total: all.length, hasMore: matches.length > emails.length, nextBeforeUid: emails[emails.length - 1]?.uid, uidValidity: '1' }
        },
        async body({ folder, uid, uidValidity }) {
            const [item] = find({ folder, uids: [uid], uidValidity })
            return { success: true, ...structuredClone(item), attachments: structuredClone(item.attachments ?? []) }
        },
        async setFlag(request) {
            const flag = { seen: '\\Seen', flagged: '\\Flagged', answered: '\\Answered' }[request.flag]
            for (const item of find(request)) {
                item.flags = item.flags.filter(value => value !== flag)
                if (request.value) item.flags.push(flag)
            }
            return { success: true }
        },
        async move(request) {
            const target = folderPath(request.toFolder ?? folders.find(item => item.role === request.role)?.path)
            for (const item of find(request)) item.folder = target
            return { success: true }
        },
        async trash(request) {
            for (const item of find(request)) {
                if (request.permanent) {
                    if (!request.confirmed || item.folder !== 'Trash') throw new Error('Confirm permanent deletion in Trash.')
                    messages.splice(messages.indexOf(item), 1)
                } else item.folder = 'Trash'
            }
            return { success: true }
        },
        async chooseAttachments() {
            return { success: true, attachments: [{ ...attachment }] }
        },
        async saveAttachment() { return unavailable() },
        async draftList() { return { success: true, drafts: structuredClone([...drafts.values()]) } },
        async draftGet({ id }) {
            const draft = drafts.get(id)
            return draft ? { success: true, draft: structuredClone(draft) } : { success: false, error: 'Draft not found.' }
        },
        async draftSave(data) {
            const id = data.id ?? `draft-${++draftNumber}`
            const attachmentIds = (data.attachmentIds ?? []).filter(id => id === attachment.id)
            const draft: MailDraft = {
                id, to: data.to, cc: data.cc, bcc: data.bcc, subject: data.subject, body: data.body, isHtml: data.isHtml,
                replyTo: data.replyTo, inReplyTo: data.inReplyTo, references: data.references,
                updatedAt: new Date().toISOString(), attachmentIds, attachments: attachmentIds.map(() => ({ ...attachment })),
                syncState: 'pending',
            }
            if (data.sync) {
                try { checkConnection(); draft.syncState = 'synced' }
                catch (error) { draft.syncState = 'error'; draft.syncError = String(error) }
            }
            drafts.set(id, draft)
            return { success: true, draft: structuredClone(draft) }
        },
        async draftDelete({ id }) { return { success: drafts.delete(id) } },
        async send({ to, cc, subject, body, isHtml, inReplyTo, references, attachmentIds }) {
            try { checkConnection() }
            catch (error) { return { success: false, error: String(error), delivery: 'failed', sentCopy: 'not-attempted' } }
            const messageId = `<demo-sent-${uid}@demo.invalid>`
            messages.unshift({
                uid: uid++, uidValidity: '1', date: new Date().toISOString(), from: demoAccount.email, to, cc, subject,
                bodyText: isHtml ? body.replace(/<[^>]*>/g, ' ') : body, bodyHtml: isHtml ? body : undefined,
                folder: 'Sent', flags: ['\\Seen'], messageId, inReplyTo, references,
                attachments: attachmentIds?.includes(attachment.id) ? [{ ...attachment }] : [],
            })
            return { success: true, messageId, delivery: 'sent', sentCopy: 'saved' }
        },
    }
}
