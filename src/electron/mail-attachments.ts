import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dialog } from 'electron';
import {
    mailAccountKey, MAX_ATTACHMENT_BYTES, type MailAccount, type MailAttachment,
} from './core/mail.js';
import Logger from './helpers/Logger.js';

export interface StoredAttachment {
    metadata: MailAttachment;
    content: Buffer;
    accountKey: string;
    expiresAt: number;
}

const attachments = new Map<string, StoredAttachment>();
const MAX_CACHE_BYTES = 100 * 1024 * 1024;
const ATTACHMENT_LIFETIME = 24 * 60 * 60 * 1000;

export function safeAttachmentName(filename: string): string {
    const name = filename.replace(/\\/g, '/').split('/').pop() ?? '';
    // Format characters include bidi overrides, which can make "gpj.exe" read as "exe.jpg".
    const clean = name.replace(/\p{Cc}/gu, '_').replace(/\p{Cf}/gu, '').replace(/[<>:"|?*]/g, '_')
        .replace(/[. ]+$/g, '').slice(0, 180);
    return !clean || /^\.+$/.test(clean) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)
        ? 'attachment.bin' : clean;
}

function pruneAttachments(): void {
    for (const [id, attachment] of attachments) {
        if (attachment.expiresAt < Date.now()) attachments.delete(id);
    }
}

export function retainAttachment(
    account: MailAccount, content: Buffer,
    details: Omit<MailAttachment, 'id' | 'size'>,
): MailAttachment {
    pruneAttachments();
    if (content.length > MAX_ATTACHMENT_BYTES) throw new Error('Attachment exceeds the 25 MB limit');
    const used = [...attachments.values()].reduce((sum, entry) => sum + entry.content.length, 0);
    if (used + content.length > MAX_CACHE_BYTES) throw new Error('Attachment cache is full. Restart the app to release attachments.');
    const metadata: MailAttachment = {
        ...details, id: randomUUID(), filename: safeAttachmentName(details.filename), size: content.length,
    };
    attachments.set(metadata.id, {
        metadata, content: Buffer.from(content), accountKey: mailAccountKey(account),
        expiresAt: Date.now() + ATTACHMENT_LIFETIME,
    });
    return { ...metadata };
}

export function resolveAttachments(account: MailAccount, ids: string[] = []): StoredAttachment[] {
    pruneAttachments();
    const resolved = ids.map(id => {
        const entry = attachments.get(id);
        if (!entry || entry.accountKey !== mailAccountKey(account)) {
            throw new Error('Attachment is unavailable for this account. Select it again.');
        }
        entry.expiresAt = Date.now() + ATTACHMENT_LIFETIME;
        return entry;
    });
    if (resolved.reduce((total, entry) => total + entry.content.length, 0) > MAX_ATTACHMENT_BYTES) {
        throw new Error('Attachments exceed the combined 25 MB limit');
    }
    return resolved;
}

export function releaseAttachments(ids: string[]): void {
    ids.forEach(id => attachments.delete(id));
}

export function attachmentsAvailable(account: MailAccount, ids: string[]): boolean {
    pruneAttachments();
    return ids.every(id => attachments.get(id)?.accountKey === mailAccountKey(account));
}

export function clearMailAttachments(account?: MailAccount): void {
    if (!account) attachments.clear();
    else for (const [id, entry] of attachments) {
        if (entry.accountKey === mailAccountKey(account)) attachments.delete(id);
    }
}

export async function chooseMailAttachments(account: MailAccount): Promise<{ attachments: MailAttachment[]; canceled: boolean }> {
    const chosen = await dialog.showOpenDialog({ title: 'Choose attachments', properties: ['openFile', 'multiSelections'] });
    if (chosen.canceled) return { attachments: [], canceled: true };
    if (chosen.filePaths.length > 30) throw new Error('Select no more than 30 attachments');
    const selected: MailAttachment[] = [];
    let total = 0;
    try {
        for (const filename of chosen.filePaths) {
            const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
            try {
                const stat = await file.stat();
                if (!stat.isFile()) throw new Error('Attachments must be regular files');
                total += stat.size;
                if (total > MAX_ATTACHMENT_BYTES) throw new Error('Attachments exceed the combined 25 MB limit');
                const content = Buffer.alloc(stat.size);
                let read = 0;
                while (read < content.length) {
                    const result = await file.read(content, read, content.length - read, read);
                    if (!result.bytesRead) throw new Error('Attachment changed while reading. Select it again.');
                    read += result.bytesRead;
                }
                if ((await file.stat()).size !== stat.size) throw new Error('Attachment changed while reading. Select it again.');
                selected.push(retainAttachment(account, content, {
                    filename: path.basename(filename), contentType: 'application/octet-stream',
                }));
            } finally {
                await file.close();
            }
        }
        return { attachments: selected, canceled: false };
    } catch (error) {
        releaseAttachments(selected.map(item => item.id));
        throw error;
    }
}

/** Tell Windows the file came from the Internet, so SmartScreen and Office Protected View apply. */
export async function markFromInternet(filename: string, platform = process.platform): Promise<void> {
    if (platform !== 'win32') return;
    try {
        await writeFile(`${filename}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    } catch {
        // FAT/exFAT and some network drives have no alternate data streams; the save itself succeeded.
        Logger.warn('The destination does not support the Windows downloaded-file marker.');
    }
}

export async function saveMailAttachment(account: MailAccount, id: string): Promise<{ canceled: boolean }> {
    const [attachment] = resolveAttachments(account, [id]);
    const chosen = await dialog.showSaveDialog({
        title: 'Save attachment', defaultPath: safeAttachmentName(attachment.metadata.filename),
    });
    if (chosen.canceled || !chosen.filePath) return { canceled: true };
    // The path comes only from the native dialog; refuse symlinks and special files.
    const output = await open(chosen.filePath, constants.O_WRONLY | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
        if (!(await output.stat()).isFile()) throw new Error('The selected destination is not a regular file');
        await output.truncate(0);
        await output.writeFile(attachment.content);
    } finally {
        await output.close();
    }
    await markFromInternet(chosen.filePath);
    return { canceled: false };
}
