import { afterEach, expect, it, vi } from 'vitest';
import { simpleParser } from 'mailparser';

vi.mock('electron', () => ({ dialog: {} }));
import { composeMail } from '../src/electron/mail-mime';
import { clearMailAttachments, retainAttachment } from '../src/electron/mail-attachments';

const account = { email: 'alex@example.test', host: 'mail.example.test' };
afterEach(() => clearMailAttachments());

it('keeps Bcc out of the transmitted MIME while preserving the envelope and Sent copy', async () => {
    const attachment = retainAttachment(account, Buffer.from('fictional data'), { filename: 'example.txt', contentType: 'text/plain' });
    const composed = await composeMail(account, {
        to: 'sam@example.test', bcc: 'private@example.test', subject: 'Hello', body: 'Hi',
        attachmentIds: [attachment.id],
    });
    const sent = await simpleParser(composed.source);
    const copy = await simpleParser(composed.sentSource);
    expect(composed.envelope.to).toContain('private@example.test');
    expect(sent.bcc).toBeUndefined();
    expect(copy.bcc?.text).toContain('private@example.test');
    expect(sent.attachments[0].content.toString()).toBe('fictional data');
});

it('rejects header injection before creating a message', async () => {
    await expect(composeMail(account, { to: 'sam@example.test', subject: 'Hello\r\nBcc: other@example.test', body: 'Hi' })).rejects.toThrow('Invalid subject');
});
