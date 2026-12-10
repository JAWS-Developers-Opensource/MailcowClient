import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), close: vi.fn(), sent: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => '/unused' }, safeStorage: {} }));
vi.mock('nodemailer', () => ({
    default: { createTransport: () => ({ sendMail: mocks.send, close: mocks.close }) },
}));
vi.mock('../src/electron/imap', () => ({ saveSentCopy: mocks.sent }));
vi.mock('../src/electron/mail-mime', () => ({
    composeMail: async () => ({
        source: Buffer.from('message'), sentSource: Buffer.from('sent copy'),
        messageId: '<message@example.test>', envelope: { from: 'alex@example.test', to: ['sam@example.test'] },
    }),
}));

import { sendMail } from '../src/electron/mail-smtp';
import { EncryptedMailStore } from '../src/electron/mail-store';

const credentials = { email: 'alex@example.test', host: 'mail.example.test', password: 'secret' };
const message = { to: 'sam@example.test', subject: 'Hello', body: 'Hi', submissionId: 'submission-1' };
const encryption = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString(),
};

describe('SMTP delivery outcomes', () => {
    let dir: string;
    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'mailcow-smtp-'));
        mocks.send.mockReset();
        mocks.close.mockReset();
        mocks.sent.mockReset();
    });
    afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

    it('does not resend an uncertain submission after a restart', async () => {
        mocks.send.mockRejectedValue(new Error('Connection lost'));
        const first = await sendMail(credentials, message, new EncryptedMailStore(dir, encryption));
        const second = await sendMail(credentials, message, new EncryptedMailStore(dir, encryption));
        expect(first.delivery).toBe('unknown');
        expect(second).toEqual(first);
        expect(mocks.send).toHaveBeenCalledTimes(1);
    });

    it('reports a sent-copy failure without claiming delivery failed', async () => {
        mocks.send.mockResolvedValue({ accepted: ['sam@example.test'], rejected: [] });
        mocks.sent.mockRejectedValue(new Error('IMAP unavailable'));
        const result = await sendMail(credentials, message, new EncryptedMailStore(dir, encryption));
        expect(result).toMatchObject({ success: true, delivery: 'sent', sentCopy: 'failed' });
        expect(result.warning).toContain('Do not resend');
    });

    it('rejects unsafe submission IDs before sending', async () => {
        const result = await sendMail(credentials, { ...message, submissionId: 'constructor' }, new EncryptedMailStore(dir, encryption));
        expect(result).toMatchObject({ success: false, delivery: 'failed' });
        expect(mocks.send).not.toHaveBeenCalled();
    });
});
