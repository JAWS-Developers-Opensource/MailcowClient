import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
    root: process.platform === 'win32' ? 'C:\\app' : '/app',
}));
vi.mock('electron', () => ({
    app: { isPackaged: true, getAppPath: () => mocks.root },
    ipcMain: { handle: (name: string, handler: never) => mocks.handlers.set(name, handler) },
}));

import type { BrowserWindow } from 'electron';
import { bindRenderer, isAppPage, trustedHandle } from '../src/electron/utils';

const page = process.platform === 'win32' ? 'file:///C:/app/dist-react/index.html' : 'file:///app/dist-react/index.html';

describe('IPC sender validation', () => {
    const mainFrame = { url: page };
    const webContents = { mainFrame };
    const handler = vi.fn((value: unknown) => value);
    const call = (event: unknown) => mocks.handlers.get('sample')!(event, 'payload');
    beforeEach(() => {
        mainFrame.url = page;
        handler.mockClear();
        bindRenderer({ webContents, isDestroyed: () => false } as unknown as BrowserWindow);
        trustedHandle('sample', handler);
    });

    it('serves only the main frame of the application window', () => {
        expect(call({ sender: webContents, senderFrame: mainFrame })).toBe('payload');
        expect(handler).toHaveBeenCalledExactlyOnceWith('payload');
    });
    it.each([
        ['another window', () => ({ sender: { mainFrame }, senderFrame: mainFrame })],
        ['a child frame', () => ({ sender: webContents, senderFrame: { url: page } })],
        ['a detached frame', () => ({ sender: webContents, senderFrame: null })],
        ['a remote page', () => { mainFrame.url = 'https://example.test/'; return { sender: webContents, senderFrame: mainFrame }; }],
        ['another local file', () => { mainFrame.url = 'file:///tmp/index.html'; return { sender: webContents, senderFrame: mainFrame }; }],
    ])('rejects %s before running the handler', (_name, event) => {
        expect(() => call(event())).toThrow();
        expect(handler).not.toHaveBeenCalled();
    });
    it('rejects requests once the window is destroyed', () => {
        bindRenderer({ webContents, isDestroyed: () => true } as unknown as BrowserWindow);
        expect(() => call({ sender: webContents, senderFrame: mainFrame })).toThrow('restricted');
    });
    it('does not treat the development server as trusted in a packaged app', () => {
        vi.stubEnv('NODE_ENV', 'development');
        expect(isAppPage('http://localhost:6969/')).toBe(false);
        vi.unstubAllEnvs();
    });
});

describe('preload bridge surface', () => {
    const directory = new URL('../src/electron/', import.meta.url);
    const sources = readdirSync(directory).filter(name => name.endsWith('.ts'))
        .map(name => ({ name, text: readFileSync(new URL(name, directory), 'utf8') }));
    const preload = readFileSync(new URL('preload.cts', directory), 'utf8');
    const invoked = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map(match => match[1]).sort();

    it('exposes exactly the channels that have a sender-checked handler', () => {
        const handled = sources.flatMap(({ text }) => [...text.matchAll(/trustedHandle\('([^']+)'/g)].map(match => match[1]));
        const mail = sources.find(({ name }) => name === 'mail-ipc.ts')!.text;
        handled.push(...[...mail.matchAll(/^ {8}(\w+): async params/gm)].map(match => `mail:${match[1]}`));
        expect(new Set(invoked).size).toBe(invoked.length);
        expect(handled.sort()).toEqual(invoked);
    });
    it('never registers unchecked handlers or hands ipcRenderer to the page', () => {
        for (const { name, text } of sources) if (name !== 'utils.ts') expect(text, name).not.toMatch(/ipcMain/);
        expect(preload.match(/exposeInMainWorld/g)).toHaveLength(1);
        expect(preload).not.toMatch(/ipcRenderer\.(?:send|sendSync|postMessage)|:\s*ipcRenderer\s*[,}]/);
    });
});
