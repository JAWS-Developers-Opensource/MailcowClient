import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ sync: vi.fn(), compose: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => '/unused' }, safeStorage: {} }));
vi.mock('../src/electron/imap', () => ({ syncRemoteDraft: mocks.sync, deleteRemoteDraft: vi.fn() }));
vi.mock('../src/electron/mail-mime', () => ({ composeMail: mocks.compose }));
vi.mock('../src/electron/mail-attachments', () => ({
    resolveAttachments: () => [], attachmentsAvailable: () => true, retainAttachment: vi.fn(), releaseAttachments: vi.fn(),
}));

import { DraftService } from '../src/electron/drafts';
import { EncryptedMailStore } from '../src/electron/mail-store';
import { assertMailId } from '../src/electron/core/mail';

const credentials = { email: 'alex@example.test', host: 'mail.example.test', password: 'secret' };
const encryption = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString(),
};

describe('draft synchronization safety', () => {
    let dir: string;
    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'mailcow-drafts-'));
        mocks.sync.mockReset().mockRejectedValueOnce(new Error('Connection interrupted'))
            .mockResolvedValue({ folder: 'Drafts', uid: 3, uidValidity: '1' });
        mocks.compose.mockReset().mockResolvedValue({ sentSource: Buffer.from('draft') });
    });
    afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

    it('reuses the message ID for an uncertain append and blocks changes until it is reconciled', async () => {
        const service = new DraftService(new EncryptedMailStore(dir, encryption));
        const content = { to: '', subject: 'Draft', body: 'Hello' };
        const first = await service.save(credentials, content);
        expect(first.syncState).toBe('error');
        const firstMessageId = mocks.compose.mock.calls[0][2];
        await expect(service.save(credentials, { ...content, id: first.id, body: 'Changed' })).rejects.toThrow('server outcome is uncertain');
        await expect(service.delete(credentials, first.id)).rejects.toThrow('server outcome is uncertain');
        const retried = await service.save(credentials, { ...content, id: first.id });
        expect(retried.syncState).toBe('synced');
        expect(mocks.compose.mock.calls[1][2]).toBe(firstMessageId);
        await service.save(credentials, { ...content, id: first.id, body: 'Changed' });
        expect(mocks.compose.mock.calls[2][2]).not.toBe(firstMessageId);
    });

    it('rejects IDs that can address object prototype properties', () => {
        for (const id of ['__proto__', 'constructor', 'toString', 'bad/id']) {
            expect(() => assertMailId(id, 'ID')).toThrow();
        }
        expect(() => assertMailId('submission-123', 'ID')).not.toThrow();
    });
});
