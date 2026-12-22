import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dialog = vi.hoisted(() => ({ showOpenDialog: vi.fn(), showSaveDialog: vi.fn() }));
vi.mock('electron', () => ({ dialog }));

import { chooseMailAttachments, clearMailAttachments, markFromInternet, resolveAttachments, retainAttachment, safeAttachmentName, saveMailAttachment } from '../src/electron/mail-attachments';

const account = { email: 'alex@example.test', host: 'mail.example.test' };
const details = { filename: 'report.pdf', contentType: 'application/pdf' };
let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'mailcow-files-')); });
afterEach(async () => { clearMailAttachments(); await rm(dir, { recursive: true, force: true }); });

describe('attachment names', () => {
    it('shows the real extension when a sender hides it with text direction characters', () => {
        expect(safeAttachmentName('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
        expect(safeAttachmentName('a\u200B\u2066b\u2069\uFEFF.txt')).toBe('ab.txt');
        expect(safeAttachmentName('\u202E')).toBe('attachment.bin');
    });
    it('removes paths, reserved characters, control characters and streams', () => {
        expect(safeAttachmentName('..\\..\\Startup\\run.bat')).toBe('run.bat');
        expect(safeAttachmentName('/etc/cron.d/job')).toBe('job');
        expect(safeAttachmentName('a.txt:hidden.exe')).toBe('a.txt_hidden.exe');
        expect(safeAttachmentName('a\r\n\0\u0085b.txt')).toBe('a____b.txt');
        expect(safeAttachmentName('trailing. . ')).toBe('trailing');
        expect(safeAttachmentName('résumé 日本.pdf')).toBe('résumé 日本.pdf');
        expect(safeAttachmentName('x'.repeat(500))).toHaveLength(180);
    });
});

describe('saving received files', () => {
    it('writes only to the chosen path and replaces previous content', async () => {
        const target = path.join(dir, 'out.pdf');
        await writeFile(target, 'previous much longer content');
        dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });
        const { id } = retainAttachment(account, Buffer.from('new'), details);
        expect(await saveMailAttachment(account, id)).toEqual({ canceled: false });
        expect(await readFile(target, 'utf8')).toBe('new');
        await expect(saveMailAttachment({ ...account, email: 'sam@example.test' }, id)).rejects.toThrow('unavailable');
    });
    it('marks files as coming from the Internet on Windows', async () => {
        const target = path.join(dir, 'download.exe');
        await writeFile(target, 'MZ');
        await markFromInternet(target, 'win32');
        // An alternate data stream on NTFS; an ordinary sibling file elsewhere.
        expect(await readFile(`${target}:Zone.Identifier`, 'utf8')).toContain('ZoneId=3');
        expect(await readFile(target, 'utf8')).toBe('MZ');
    });
    it('keeps the saved file when the destination cannot store the marker', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(markFromInternet(path.join(dir, 'missing', 'file.exe'), 'win32')).resolves.toBeUndefined();
        await markFromInternet(path.join(dir, 'other.exe'), 'linux');
        await expect(readFile(path.join(dir, 'other.exe:Zone.Identifier'))).rejects.toThrow();
    });
    it.skipIf(process.platform === 'win32')('does not write through a symbolic link', async () => {
        const secret = path.join(dir, 'secret'), link = path.join(dir, 'link');
        await writeFile(secret, 'untouched');
        await symlink(secret, link);
        dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: link });
        const { id } = retainAttachment(account, Buffer.from('new'), details);
        await expect(saveMailAttachment(account, id)).rejects.toThrow();
        expect(await readFile(secret, 'utf8')).toBe('untouched');
    });
});

describe('attaching local files', () => {
    it('reads only files picked in the native dialog and enforces limits', async () => {
        const file = path.join(dir, 'note.txt');
        await writeFile(file, 'hello');
        dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [file] });
        const { attachments } = await chooseMailAttachments(account);
        expect(attachments).toMatchObject([{ filename: 'note.txt', size: 5 }]);
        expect(resolveAttachments(account, [attachments[0].id])[0].content.toString()).toBe('hello');
        dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: Array(31).fill(file) });
        await expect(chooseMailAttachments(account)).rejects.toThrow('30');
        dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [dir] });
        await expect(chooseMailAttachments(account)).rejects.toThrow();
        dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
        expect(await chooseMailAttachments(account)).toEqual({ attachments: [], canceled: true });
        expect(() => retainAttachment(account, Buffer.alloc(25 * 1024 * 1024 + 1), details)).toThrow('25 MB');
    });
});
