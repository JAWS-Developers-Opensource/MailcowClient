import { trustedHandle } from './utils.js';
import {
    assertFolder, assertMailString, assertRecord, assertUid, assertUidValidity, mailAccountKey, mailError,
    type AccountRequest, type MailAccount, type MailBridge, type MailCredentials,
} from './core/mail.js';
import { fetchEmailBody, fetchFolders, listEmails, moveMessages, setMessageFlag, trashMessages } from './imap.js';
import { chooseMailAttachments, saveMailAttachment } from './mail-attachments.js';
import { DraftService } from './drafts.js';
import { sendMail } from './mail-smtp.js';

export interface MailHandlerOptions {
    /** Resolve only configured accounts from the vault, never renderer-supplied passwords. */
    getCredentials(account?: MailAccount): Promise<MailCredentials>;
    drafts?: DraftService;
}

export function registerMailHandlers(options: MailHandlerOptions): void {
    const drafts = options.drafts ?? new DraftService();
    const credentials = async (params: AccountRequest = {}): Promise<MailCredentials> => {
        assertRecord(params);
        let account: MailAccount | undefined;
        if (params.account !== undefined) {
            assertRecord(params.account);
            assertMailString(params.account.email, 'account email', 320);
            assertMailString(params.account.host, 'account host', 512);
            account = { email: params.account.email, host: params.account.host };
        }
        const resolved = await options.getCredentials(account);
        if (!resolved.email || !resolved.host || (!resolved.password && !resolved.accessToken)) throw new Error('Sign in before using mail');
        if (account && mailAccountKey(account) !== mailAccountKey(resolved)) throw new Error('This account is no longer active. Try again.');
        return resolved;
    };
    const handlers: MailBridge = {
        folders: async params => {
            try { return await fetchFolders(await credentials(params)); }
            catch (error) { return { success: false, folders: [], details: [], error: mailError(error) }; }
        },
        list: async params => {
            try { return await listEmails(await credentials(params), params); }
            catch (error) { return { success: false, emails: [], total: 0, hasMore: false, error: mailError(error) }; }
        },
        body: async params => {
            try {
                const account = await credentials(params);
                assertFolder(params.folder);
                assertUid(params.uid);
                assertUidValidity(params.uidValidity);
                return await fetchEmailBody({ ...account, folder: params.folder, uid: params.uid, uidValidity: params.uidValidity });
            } catch (error) { return { success: false, error: mailError(error) }; }
        },
        setFlag: async params => {
            try { await setMessageFlag(await credentials(params), params); return { success: true }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        move: async params => {
            try { await moveMessages(await credentials(params), params); return { success: true }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        trash: async params => {
            try { await trashMessages(await credentials(params), params); return { success: true }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        chooseAttachments: async params => {
            try { return { success: true, ...await chooseMailAttachments(await credentials(params)) }; }
            catch (error) { return { success: false, attachments: [], error: mailError(error) }; }
        },
        saveAttachment: async params => {
            try {
                const account = await credentials(params);
                assertMailString(params.id, 'attachment ID', 128);
                return { success: true, ...await saveMailAttachment(account, params.id) };
            } catch (error) { return { success: false, error: mailError(error) }; }
        },
        draftList: async params => {
            try { return { success: true, drafts: await drafts.list(await credentials(params)) }; }
            catch (error) { return { success: false, drafts: [], error: mailError(error) }; }
        },
        draftGet: async params => {
            try { return { success: true, draft: await drafts.get(await credentials(params), params.id) }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        draftSave: async params => {
            try { return { success: true, draft: await drafts.save(await credentials(params), params) }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        draftDelete: async params => {
            try { await drafts.delete(await credentials(params), params.id); return { success: true }; }
            catch (error) { return { success: false, error: mailError(error) }; }
        },
        send: async params => {
            try { return await sendMail(await credentials(params), params); }
            catch (error) { return { success: false, delivery: 'failed', sentCopy: 'not-attempted', error: mailError(error) }; }
        },
    };
    for (const method of Object.keys(handlers) as (keyof MailBridge)[]) {
        const handler = handlers[method] as (params?: unknown) => Promise<unknown>;
        trustedHandle(`mail:${method}`, handler);
    }
}
