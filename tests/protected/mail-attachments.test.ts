import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ dialog: {} }));
import {
    attachmentsAvailable, clearMailAttachments, resolveAttachments, retainAttachment, safeAttachmentName,
} from '../../src/electron/mail-attachments';

const account = { email: 'alex@example.test', host: 'mail.example.test' };
const other = { email: 'sam@example.test', host: 'mail.example.test' };
afterEach(() => { clearMailAttachments(); vi.useRealTimers(); });

describe('attachment isolation', () => {
    it('copies attachment data and rejects access from another account', () => {
        const input = Buffer.from('original');
        const item = retainAttachment(account, input, { filename: '../../report.txt', contentType: 'text/plain' });
        input.fill(0);
        expect(item.filename).toBe('report.txt');
        expect(resolveAttachments(account, [item.id])[0].content.toString()).toBe('original');
        expect(attachmentsAvailable(other, [item.id])).toBe(false);
        expect(() => resolveAttachments(other, [item.id])).toThrow('unavailable for this account');
    });

    it('expires unused attachments and clears only the selected account', () => {
        vi.useFakeTimers();
        const first = retainAttachment(account, Buffer.from('a'), { filename: 'a.txt', contentType: 'text/plain' });
        const second = retainAttachment(other, Buffer.from('b'), { filename: 'b.txt', contentType: 'text/plain' });
        clearMailAttachments(account);
        expect(attachmentsAvailable(account, [first.id])).toBe(false);
        expect(attachmentsAvailable(other, [second.id])).toBe(true);
        vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
        expect(attachmentsAvailable(other, [second.id])).toBe(false);
        expect(() => resolveAttachments(other, [second.id])).toThrow('unavailable');
    });

    it.each(['CON', 'nul.txt', '..', 'C:\\private\\PRN.txt'])('avoids unsafe destination name %s', filename => {
        expect(safeAttachmentName(filename)).toBe('attachment.bin');
    });
});
