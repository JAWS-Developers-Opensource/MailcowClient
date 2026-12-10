import type { MailAttachment, MailDraft, MailBody, MailMessage, MailSearch, MailFolder, MailAccount } from '../../../electron/core/mail';

export type { MailAttachment, MailDraft, MailBody, MailMessage, MailSearch, MailFolder, MailAccount };
export type ImapEmail = MailMessage;
export type ImapEmailBody = MailBody;
export type ComposeSeed = {
    to?:string; cc?:string; bcc?:string; subject?:string; body?:string; isHtml?:boolean;
    attachments?:MailAttachment[]; inReplyTo?:string; references?:string[]; draftId?:string;
};
