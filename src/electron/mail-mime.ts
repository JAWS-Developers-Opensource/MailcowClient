import { randomUUID } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type { ComposeMessage, MailAccount } from './core/mail.js';
import { assertCompose, MAX_MESSAGE_BYTES } from './core/mail.js';
import { resolveAttachments } from './mail-attachments.js';

export interface ComposedMail {
    source: Buffer;
    sentSource: Buffer;
    messageId: string;
    envelope: { from: string; to: string[] };
}

export async function composeMail(
    account: MailAccount, message: ComposeMessage, messageId = `<${randomUUID()}@mailcowclient.local>`, draft = false,
): Promise<ComposedMail> {
    assertCompose(message, draft);
    const attachments = resolveAttachments(account, message.attachmentIds);
    const compiled = new MailComposer({
        from: account.email, to: message.to, cc: message.cc, bcc: message.bcc,
        subject: message.subject, messageId, date: new Date(),
        ...(message.isHtml ? {
            html: message.body,
            // This is an alternative, not a sanitizer; HTML is never trusted when rendered.
            text: message.body.replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim(),
        } : { text: message.body }),
        replyTo: message.replyTo, inReplyTo: message.inReplyTo, references: message.references,
        attachments: attachments.map(attachment => ({
            filename: attachment.metadata.filename, content: attachment.content,
            contentType: attachment.metadata.contentType,
        })),
        disableFileAccess: true, disableUrlAccess: true,
    }).compile();
    compiled.keepBcc = true;
    const sentSource = await compiled.build();
    // The saved copy records Bcc; the SMTP DATA payload must not reveal it.
    const separator = sentSource.indexOf('\r\n\r\n');
    if (separator < 0) throw new Error('Could not compose MIME headers');
    const headers = sentSource.subarray(0, separator).toString('utf8')
        .replace(/^Bcc:[^\r\n]*(?:\r\n[ \t][^\r\n]*)*\r\n?/gmi, '');
    const source = Buffer.concat([Buffer.from(`${headers}\r\n\r\n`), sentSource.subarray(separator + 4)]);
    if (sentSource.length > MAX_MESSAGE_BYTES) throw new Error('Composed message exceeds the 40 MB limit');
    const envelope = compiled.getEnvelope();
    return { source, sentSource, messageId, envelope: { from: envelope.from || account.email, to: envelope.to ?? [] } };
}
