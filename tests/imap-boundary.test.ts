import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ client: {} as Record<string, unknown>, options: vi.fn() }));
vi.mock('electron', () => ({ dialog: {} }));
vi.mock('imapflow', () => ({ ImapFlow: function (options: unknown) { mocks.options(options); return mocks.client; } }));

import { closeConnection, fetchEmailBody, fetchFolders, listEmails, moveMessages, pollUnreadSnapshot, setMessageFlag, trashMessages } from '../src/electron/imap';
import { attachmentsAvailable } from '../src/electron/mail-attachments';

const account = { email: 'alex@example.test', host: 'mail.example.test', password: 'fixture' };
const target = { folder: 'INBOX', uids: [7], uidValidity: '1' };
const release = vi.fn();

beforeEach(() => {
    closeConnection();
    mocks.options.mockClear();
    release.mockClear();
    mocks.client = {
        usable: true, on: vi.fn(), connect: vi.fn(async () => {}), close: vi.fn(), capabilities: new Map([['UIDPLUS', true], ['MOVE', true]]),
        mailbox: { exists: 9, uidNext: 10, uidValidity: 1n }, getMailboxLock: vi.fn(async () => ({ release })),
        messageFlagsAdd: vi.fn(async () => true), messageFlagsRemove: vi.fn(async () => true), messageMove: vi.fn(async () => true),
        messageDelete: vi.fn(async () => true), search: vi.fn(async () => [9]), fetch: vi.fn(async function* () { /* no messages */ }),
        list: vi.fn(async () => [{ path: 'INBOX', name: 'INBOX', delimiter: '/', flags: new Set() },
            { path: 'Trash', name: 'Trash', delimiter: '/', flags: new Set(), specialUse: '\\Trash' }]),
        fetchOne: vi.fn(async (_uid: number, query: { size?: boolean }) => query.size ? { size: 200 } : { source: Buffer.from(
            'From: sam@example.test\r\nSubject: Hi\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nHello\r\n' +
            '--b\r\nContent-Type: application/x-msdownload\r\nContent-Disposition: attachment; filename="../../evil.exe"\r\n\r\nMZ\r\n--b--\r\n') }),
    };
});

describe('IMAP transport', () => {
    it.each([[undefined, true], [{ host: 'imap.example.test', port: 143, secure: false }, false]])('always requires verified TLS (%j)', async (imap, secure) => {
        await fetchFolders({ ...account, imap });
        expect(mocks.options).toHaveBeenCalledWith(expect.objectContaining({
            secure, ...(secure ? {} : { doSTARTTLS: true }), logger: false, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        }));
    });
    it('reuses a connection only for identical credentials', async () => {
        await fetchFolders(account);
        await fetchFolders(account);
        expect(mocks.options).toHaveBeenCalledOnce();
        await fetchFolders({ ...account, password: 'rotated' });
        expect(mocks.options).toHaveBeenCalledTimes(2);
    });
    it('reports connection failures without throwing raw state', async () => {
        mocks.client.connect = vi.fn(async () => { throw new Error('refused'); });
        expect(await fetchFolders(account)).toMatchObject({ success: false, error: 'refused' });
        expect(mocks.client.close).toHaveBeenCalled();
    });
});

describe('message operations', () => {
    it('stops when the folder was recreated on the server', async () => {
        await expect(moveMessages(account, { ...target, uidValidity: '2', toFolder: 'Trash' })).rejects.toThrow('changed on the server');
        expect(mocks.client.messageMove).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledOnce();
    });
    it('moves to trash by default and deletes only after explicit confirmation', async () => {
        await trashMessages(account, target);
        expect(mocks.client.messageMove).toHaveBeenCalledWith([7], 'Trash', { uid: true });
        await expect(trashMessages(account, { ...target, permanent: true })).rejects.toThrow('confirmation');
        expect(mocks.client.messageDelete).not.toHaveBeenCalled();
        await trashMessages(account, { ...target, permanent: true, confirmed: true });
        expect(mocks.client.messageDelete).toHaveBeenCalledWith([7], { uid: true });
    });
    it('refuses unsafe expunge fallbacks', async () => {
        mocks.client.capabilities = new Map();
        await expect(moveMessages(account, { ...target, toFolder: 'Trash' })).rejects.toThrow('cannot safely move');
        await expect(trashMessages(account, { ...target, permanent: true, confirmed: true })).rejects.toThrow('cannot safely delete');
    });
    it('rejects malformed requests before connecting', async () => {
        const invalid = [{ ...target, folder: 'A\r\nX DELETE INBOX' }, { ...target, uids: [] }, { ...target, uids: [0] },
            { ...target, uids: ['1:*'] }, { ...target, uids: Array(501).fill(1) }, { ...target, uidValidity: 'x' }];
        for (const request of invalid) {
            await expect(moveMessages(account, { ...request, toFolder: 'Trash' } as never)).rejects.toThrow();
            await expect(setMessageFlag(account, { ...request, flag: 'seen', value: true } as never)).rejects.toThrow();
        }
        await expect(setMessageFlag(account, { ...target, flag: 'deleted', value: true } as never)).rejects.toThrow('Invalid message flag');
        await expect(moveMessages(account, { ...target, role: 'inbox' } as never)).rejects.toThrow('Invalid folder role');
        for (const search of [{ text: 'a\r\nb' }, { since: 'yesterday' }, { unread: 'yes' }, []]) {
            expect(await listEmails(account, { folder: 'INBOX', search } as never)).toMatchObject({ success: false });
        }
        expect(await listEmails(account, { folder: 'INBOX', limit: 1000 })).toMatchObject({ success: false });
        expect(mocks.options).not.toHaveBeenCalled();
    });
    it('lists a bounded window and polls metadata only', async () => {
        expect(await listEmails(account, { folder: 'INBOX', limit: 1, search: { from: 'sam', since: '2026-01-01', unread: true, flagged: false } }))
            .toMatchObject({ success: true, total: 9, hasMore: true, nextBeforeUid: 9 });
        expect(await pollUnreadSnapshot(account)).toMatchObject({ uids: [9], uidNext: 10, uidValidity: '1' });
    });
});

describe('message bodies', () => {
    it('neutralizes attachment paths and binds content to the account', async () => {
        const body = await fetchEmailBody({ ...account, folder: 'INBOX', uid: 7 });
        expect(body).toMatchObject({ success: true, subject: 'Hi', attachments: [{ filename: 'evil.exe' }] });
        const ids = body.attachments!.map(item => item.id);
        expect(attachmentsAvailable(account, ids)).toBe(true);
        expect(attachmentsAvailable({ ...account, email: 'sam@example.test' }, ids)).toBe(false);
        closeConnection(account);
        expect(attachmentsAvailable(account, ids)).toBe(false);
    });
    it('refuses oversized messages before downloading them', async () => {
        const fetchOne = vi.fn(async () => ({ size: 41 * 1024 * 1024 }));
        mocks.client.fetchOne = fetchOne;
        expect(await fetchEmailBody({ ...account, folder: 'INBOX', uid: 7 })).toMatchObject({ success: false, error: expect.stringContaining('40 MB') });
        expect(fetchOne).toHaveBeenCalledOnce();
    });
});
