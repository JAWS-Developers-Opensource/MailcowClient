import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let renderer: BrowserWindow | undefined;

export function isDev(): boolean {
    return !app.isPackaged && process.env.NODE_ENV === 'development';
}

export function bindRenderer(window: BrowserWindow): void {
    renderer = window;
}

export function isAppPage(value: string): boolean {
    const url = new URL(value);
    if (isDev()) return url.origin === 'http://localhost:6969';
    return url.protocol === 'file:' && fileURLToPath(url) === path.join(app.getAppPath(), 'dist-react', 'index.html');
}

function assertSender(event: IpcMainInvokeEvent): void {
    const frame = event.senderFrame;
    if (!renderer || renderer.isDestroyed() || event.sender !== renderer.webContents ||
        !frame || frame !== event.sender.mainFrame || !isAppPage(frame.url)) {
        throw new Error('IPC is restricted to the application window.');
    }
}

export function trustedHandle<Args extends unknown[], Result>(
    channel: string, handler: (...args: Args) => Result,
): void {
    ipcMain.handle(channel, (event, ...args: Args) => {
        assertSender(event);
        return handler(...args);
    });
}
