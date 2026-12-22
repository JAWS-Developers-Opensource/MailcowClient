import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    handlers: new Map<string, (params?: unknown) => Promise<{ success: boolean; error?: string }>>(),
    imap: { fetchEmailBody: vi.fn(), fetchFolders: vi.fn(), listEmails: vi.fn(), moveMessages: vi.fn(), setMessageFlag: vi.fn(), trashMessages: vi.fn() },
    files: { chooseMailAttachments: vi.fn(), saveMailAttachment: vi.fn() }, send: vi.fn(),
}));
vi.mock('../src/electron/utils', () => ({ trustedHandle: (name: string, handler: never) => mocks.handlers.set(name, handler) }));
vi.mock('../src/electron/imap', () => mocks.imap);
vi.mock('../src/electron/mail-attachments', () => mocks.files);
vi.mock('../src/electron/mail-smtp', () => ({ sendMail: mocks.send }));
vi.mock('../src/electron/drafts', () => ({ DraftService: class {} }));

import { assertCompose, assertHeader, assertMailId, assertUid, composeFields, mailAccountKey, type ComposeMessage } from '../src/electron/core/mail';
import { registerMailHandlers } from '../src/electron/mail-ipc';
import type { DraftService } from '../src/electron/drafts';

const account = { email: 'alex@example.test', host: 'mail.example.test' };
const message = { to: 'sam@example.test', subject: 'Hi', body: 'Hello' };

describe('compose validation', () => {
    it.each([
        { ...message, to: 'a@b.test\r\nBcc: c@d.test' }, { ...message, cc: 'a\nb' }, { ...message, bcc: 'a\rb' }, { ...message, replyTo: 'a\nb' },
        { ...message, inReplyTo: '<a>\r\nX: y' }, { ...message, references: ['<a>\n'] }, { ...message, references: Array(101).fill('<a>') },
        { ...message, to: '' }, { ...message, to: 5 }, { ...message, subject: 'x'.repeat(5000) }, { ...message, body: 'a\0' },
        { ...message, body: 'x'.repeat(5 * 1024 * 1024 + 1) }, { ...message, isHtml: 'yes' }, { ...message, attachmentIds: 'all' },
        { ...message, attachmentIds: ['a', 'a'] }, { ...message, attachmentIds: Array(31).fill('a') }, null, [], 'text',
    ])('rejects malformed input #%#', value => { expect(() => assertCompose(value)).toThrow(); });
    it('accepts Bcc-only mail and incomplete drafts', () => {
        expect(() => assertCompose({ ...message, to: '', bcc: 'a@b.test' })).not.toThrow();
        expect(() => assertCompose({ ...message, to: '' }, true)).not.toThrow();
    });
    it('drops transport options supplied by the renderer', () => {
        const hostile = { ...message, path: '/etc/passwd', raw: 'x', headers: {}, from: 'ceo@example.test', attachments: [{ path: '/etc/passwd' }] };
        expect(Object.keys(composeFields(hostile as ComposeMessage))).not.toEqual(expect.arrayContaining(['path']));
        for (const key of ['raw', 'headers', 'from', 'attachments']) expect(composeFields(hostile as ComposeMessage)).not.toHaveProperty(key);
    });
    it('rejects prototype keys, separators and invalid UIDs', () => {
        for (const id of ['__proto__', 'constructor', 'toString', '../a', 'a b', '', 'x'.repeat(129)]) expect(() => assertMailId(id, 'ID')).toThrow();
        for (const uid of [0, -1, 1.5, NaN, 2 ** 32, '1']) expect(() => assertUid(uid)).toThrow();
        expect(() => assertHeader('ok', 'x')).not.toThrow();
        expect(mailAccountKey({ email: 'A@B.test', host: 'H.test.' })).toBe(mailAccountKey({ email: 'a@b.test', host: 'h.test' }));
    });
});

describe('mail IPC handlers', () => {
    const getCredentials = vi.fn();
    const drafts = { list: vi.fn(), get: vi.fn(), save: vi.fn(), delete: vi.fn() };
    const invoke = (name: string, params?: unknown) => mocks.handlers.get(`mail:${name}`)!(params);
    beforeEach(() => {
        for (const group of [mocks.imap, mocks.files, drafts]) for (const mock of Object.values(group)) mock.mockReset().mockResolvedValue({ success: true });
        mocks.send.mockReset().mockResolvedValue({ success: true });
        getCredentials.mockReset().mockResolvedValue({ ...account, password: 'fixture-secret' });
        registerMailHandlers({ getCredentials, drafts: drafts as unknown as DraftService });
    });
    const all = ['folders', 'list', 'body', 'setFlag', 'move', 'trash', 'chooseAttachments', 'saveAttachment', 'draftList', 'draftGet', 'draftSave', 'draftDelete', 'send'];
    const valid = { account, folder: 'INBOX', uid: 1, uids: [1], id: 'a', ...message };

    it.each(all)('%s works for the resolved account and never returns the password', async name => {
        const result = await invoke(name, valid);
        expect(result.success).toBe(true);
        expect(JSON.stringify(result)).not.toContain('fixture-secret');
        expect(getCredentials).toHaveBeenCalledWith(account);
    });
    it.each(all)('%s fails safely for signed-out, switched or malformed accounts', async name => {
        for (const bad of [[], 'x', { account: 'x' }, { account: { email: 1, host: 'h' } }]) expect((await invoke(name, bad)).success).toBe(false);
        getCredentials.mockResolvedValueOnce({ ...account, password: '' });
        expect((await invoke(name, valid)).error).toMatch('Sign in');
        getCredentials.mockResolvedValueOnce({ email: 'sam@example.test', host: account.host, password: 'x' });
        expect((await invoke(name, valid)).error).toMatch('no longer active');
        for (const group of [mocks.imap, mocks.files, drafts]) for (const mock of Object.values(group)) expect(mock).not.toHaveBeenCalled();
        expect(mocks.send).not.toHaveBeenCalled();
    });
    it('reports main-process failures as results', async () => {
        mocks.imap.moveMessages.mockRejectedValue(new Error('nope'));
        expect(await invoke('move', valid)).toEqual({ success: false, error: 'nope' });
        expect(await invoke('body', { ...valid, uid: '1:*' })).toMatchObject({ success: false, error: 'Invalid message UID' });
    });
});
