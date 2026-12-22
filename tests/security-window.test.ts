import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ open: vi.fn(async () => {}), app: { isPackaged: true, getAppPath: () => process.platform === 'win32' ? 'C:\\app' : '/app' } }));
vi.mock('electron', () => ({ shell: { openExternal: mocks.open }, app: mocks.app, ipcMain: {} }));

import type { BrowserWindow, Session } from 'electron';
import { externalUrl } from '../src/electron/core/external-url';
import { CSP, hardenSession, hardenWindow } from '../src/electron/security';
import { webLink } from '../src/ui/src/helpers/webLink';

const appPage = process.platform === 'win32' ? 'file:///C:/app/dist-react/index.html' : 'file:///app/dist-react/index.html';
const hostile = ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'smb://host/share', 'ms-msdt:/id', 'vbscript:x',
    'https://user:pass@example.test/', 'not a url', '', '//example.test', `https://example.test/${'a'.repeat(9000)}`];

describe('links leaving the application', () => {
    it.each(hostile)('refuses %.40s', value => { expect(externalUrl(value)).toBeUndefined(); });
    it('accepts ordinary web links', () => {
        expect(externalUrl('https://example.test/a?b#c')).toBe('https://example.test/a?b#c');
        expect(externalUrl('http://example.test')).toBe('http://example.test/');
    });
    it('does not turn an imported contact website into a script or file link', () => {
        expect(webLink('example.test')).toBe('https://example.test/');
        expect(webLink('example.test:8443/x')).toBe('https://example.test:8443/x');
        expect(webLink('https://example.test')).toBe('https://example.test/');
        for (const value of [' javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '']) {
            expect(webLink(value)).toBeUndefined();
        }
    });
});

describe('window and session policy', () => {
    const events = new Map<string, (event: { preventDefault(): void }, url: string) => void>();
    let openHandler: (details: { url: string }) => { action: string };
    const closeDevTools = vi.fn();
    beforeEach(() => {
        events.clear();
        mocks.open.mockClear();
        hardenWindow({ webContents: {
            on: (name: string, handler: never) => events.set(name, handler),
            setWindowOpenHandler: (handler: never) => { openHandler = handler; }, closeDevTools,
        } } as unknown as BrowserWindow);
    });

    it.each(['will-navigate', 'will-redirect'])('%s cannot leave the application page', name => {
        const allowed = (url: string) => {
            const preventDefault = vi.fn();
            events.get(name)!({ preventDefault }, url);
            return !preventDefault.mock.calls.length;
        };
        expect(allowed(`${appPage}#/mail`)).toBe(true);
        for (const url of ['https://example.test/', 'file:///etc/passwd', 'http://localhost:6969/', '%%%']) expect(allowed(url)).toBe(false);
    });

    it('never opens child windows and only hands web links to the browser', () => {
        expect(openHandler({ url: 'https://example.test/' })).toEqual({ action: 'deny' });
        expect(mocks.open).toHaveBeenCalledExactlyOnceWith('https://example.test/');
        for (const url of hostile) expect(openHandler({ url })).toEqual({ action: 'deny' });
        expect(mocks.open).toHaveBeenCalledOnce();
    });

    it('blocks webviews and production developer tools', () => {
        const preventDefault = vi.fn();
        events.get('will-attach-webview')!({ preventDefault }, '');
        expect(preventDefault).toHaveBeenCalledOnce();
        events.get('devtools-opened')!({ preventDefault }, '');
        expect(closeDevTools).toHaveBeenCalledOnce();
    });

    it('denies every permission and enforces a CSP without remote origins', () => {
        const session = {
            webRequest: { onHeadersReceived: vi.fn() }, setPermissionRequestHandler: vi.fn(),
            setPermissionCheckHandler: vi.fn(), setDevicePermissionHandler: vi.fn(),
        };
        hardenSession(session as unknown as Session);
        const answer = vi.fn();
        session.setPermissionRequestHandler.mock.calls[0][0](null, 'media', answer);
        expect(answer).toHaveBeenCalledWith(false);
        expect(session.setPermissionCheckHandler.mock.calls[0][0]()).toBe(false);
        expect(session.setDevicePermissionHandler.mock.calls[0][0]()).toBe(false);
        const respond = vi.fn();
        session.webRequest.onHeadersReceived.mock.calls[0][0]({ responseHeaders: { a: ['b'] } }, respond);
        expect(respond.mock.calls[0][0].responseHeaders).toMatchObject({ a: ['b'], 'Content-Security-Policy': [CSP] });
        expect(CSP).not.toMatch(/https?:|unsafe-eval|\*/);
        expect(CSP).toContain("script-src 'self';");
    });
});
