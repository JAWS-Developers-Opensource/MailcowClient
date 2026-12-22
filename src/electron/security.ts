import { shell, type BrowserWindow, type Session } from 'electron';
import { externalUrl } from './core/external-url.js';
import { isAppPage, isDev } from './utils.js';
import Logger from './helpers/Logger.js';

export const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
].join('; ');

export function hardenSession(session: Session): void {
    // Vite's development server needs inline scripts and a websocket.
    if (!isDev()) {
        session.webRequest.onHeadersReceived((details, callback) => {
            callback({
                responseHeaders: {
                    ...details.responseHeaders,
                    'Content-Security-Policy': [CSP],
                    'X-Content-Type-Options': ['nosniff'],
                    'X-Frame-Options': ['DENY'],
                },
            });
        });
    }
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.setPermissionCheckHandler(() => false);
    session.setDevicePermissionHandler(() => false);
}

export function hardenWindow({ webContents }: BrowserWindow): void {
    const stayInApp = (event: { preventDefault(): void }, url: string) => {
        try {
            if (isAppPage(url)) return;
        } catch {
            Logger.warn('Blocked malformed navigation.');
        }
        event.preventDefault();
    };
    webContents.on('will-navigate', stayInApp);
    webContents.on('will-redirect', stayInApp);
    webContents.on('will-attach-webview', event => event.preventDefault());
    webContents.setWindowOpenHandler(({ url }) => {
        const link = externalUrl(url);
        if (link) void shell.openExternal(link).catch(() => Logger.warn('Could not open the link in your browser.'));
        return { action: 'deny' };
    });
    if (!isDev()) webContents.on('devtools-opened', () => webContents.closeDevTools());
}
