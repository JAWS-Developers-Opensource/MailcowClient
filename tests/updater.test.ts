import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    fetch: vi.fn(), quit: vi.fn(), relaunch: vi.fn(), openPath: vi.fn(), spawn: vi.fn(), execFile: vi.fn(),
    version: '1.2.3', userData: '',
}));
vi.mock('electron', () => ({
    app: { isPackaged: true, getVersion: () => mocks.version, getPath: () => mocks.userData, quit: mocks.quit, relaunch: mocks.relaunch },
    net: { fetch: mocks.fetch }, shell: { openPath: mocks.openPath },
}));
vi.mock('node:child_process', () => ({ spawn: mocks.spawn, execFile: mocks.execFile }));
import { checkForUpdates, installUpdate } from '../src/electron/updater';

const API = 'https://api.github.com/repos/JAWS-Developers-Opensource/MailcowClient/releases/latest';
const DOWNLOADS = 'https://github.com/JAWS-Developers-Opensource/MailcowClient/releases/download/v1.2.4/';
const installer = 'new installer';
const names = { win32: 'Mailcow.Client.Setup.1.2.4.exe', darwin: 'Mailcow.Client-1.2.4-arm64.dmg', linux: 'mailcowclient_1.2.4_amd64.deb' };
const asset = (name: string) => ({
    name, size: installer.length, browser_download_url: DOWNLOADS + name,
    digest: `sha256:${createHash('sha256').update(installer).digest('hex')}`,
});
const release = (tag_name: string, extra = {}) => Response.json({ tag_name, html_url: 'https://github.com/x', name: null, body: null, ...extra });
const original = { platform: process.platform, arch: process.arch, resourcesPath: process.resourcesPath };
const runOn = (platform: string, arch = platform === 'darwin' ? 'arm64' : 'x64') => {
    for (const [key, value] of Object.entries({ platform, arch, resourcesPath: mocks.userData })) Object.defineProperty(process, key, { value, configurable: true });
};
const file = (name: string) => path.join(mocks.userData, 'updates', name);
/** Serves the release, then the installer. */
const serve = (assets: unknown[], body = installer) => mocks.fetch.mockImplementation(async (url: string) => url === API ? release('v1.2.4', { assets }) : new Response(body));

beforeEach(() => {
    for (const mock of Object.values(mocks)) if (typeof mock === 'function') mock.mockReset();
    mocks.version = '1.2.3';
    mocks.userData = mkdtempSync(path.join(tmpdir(), 'mailcow updater-'));
    writeFileSync(path.join(mocks.userData, 'package-type'), 'deb');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('PORTABLE_EXECUTABLE_FILE', undefined);
});
afterEach(() => {
    for (const [key, value] of Object.entries(original)) Object.defineProperty(process, key, { value, configurable: true });
    vi.unstubAllEnvs();
    rmSync(mocks.userData, { recursive: true, force: true });
});

describe('version check', () => {
    it.each([['v1.2.4', true], ['v1.10.0', true], ['2.0.0', true], ['v1.2.3', false], ['v1.2.2', false], ['v0.9.9', false], ['v1.2.4-beta.1', false], ['garbage', false]])('compares %s numerically', async (tag, newer) => {
        mocks.fetch.mockResolvedValue(release(tag));
        expect(await checkForUpdates()).toMatchObject({ updateAvailable: newer, ready: false, currentVersion: '1.2.3', releaseNotes: '' });
        expect(mocks.fetch.mock.calls[0][0]).toBe(API);
    });
    it.each([['1.2.4-beta.1', true], ['1.2.5-beta.1', false]])('offers stable 1.2.4 to %s: %s', async (version, newer) => {
        mocks.version = version;
        mocks.fetch.mockResolvedValue(release('v1.2.4'));
        expect((await checkForUpdates()).updateAvailable).toBe(newer);
    });
    it.each(['draft', 'prerelease'])('ignores a %s', async flag => {
        mocks.fetch.mockResolvedValue(release('v9.0.0', { [flag]: true }));
        expect((await checkForUpdates()).updateAvailable).toBe(false);
    });
    it('treats a missing release as current but surfaces other failures', async () => {
        mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
        expect((await checkForUpdates()).updateAvailable).toBe(false);
        mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
        await expect(checkForUpdates()).rejects.toThrow('500');
    });
    it('removes the old installer once the app is up to date', async () => {
        mkdirSync(path.join(mocks.userData, 'updates'));
        writeFileSync(file('old.exe'), 'old');
        mocks.fetch.mockResolvedValue(release('v1.2.3'));
        await checkForUpdates();
        expect(existsSync(path.join(mocks.userData, 'updates'))).toBe(false);
    });
});

describe('download', () => {
    it.each(Object.entries(names))('fetches the %s installer once, even for simultaneous and later checks', async (platform, name) => {
        runOn(platform);
        serve(Object.values(names).map(asset));
        const [first, second] = await Promise.all([checkForUpdates(), checkForUpdates()]);
        expect(first).toMatchObject({ updateAvailable: true, ready: true, latestVersion: '1.2.4' });
        expect(second).toBe(first);
        expect(readFileSync(file(name), 'utf8')).toBe(installer);
        expect((await checkForUpdates()).ready).toBe(true);
        expect(mocks.fetch.mock.calls.map(([url]) => url)).toEqual([API, DOWNLOADS + name, API]);
    });
    it.each([
        ['the content is altered', asset(names.win32), 'bad installer'],
        ['the content is too large', asset(names.win32), `${installer} and more`],
        ['the digest is missing', { ...asset(names.win32), digest: null }, installer],
        ['the file is hosted elsewhere', { ...asset(names.win32), browser_download_url: 'https://evil.test/setup.exe' }, installer],
        ['there is no file for this system', asset(names.linux), installer],
    ])('offers only the release page when %s', async (_reason, item, body) => {
        runOn('win32');
        serve([item], body);
        expect(await checkForUpdates()).toMatchObject({ updateAvailable: true, ready: false });
        expect(existsSync(file(names.win32))).toBe(false);
        await expect(installUpdate()).rejects.toThrow('No update');
        expect(mocks.spawn).not.toHaveBeenCalled();
    });
    it('does not download for copies it cannot replace', async () => {
        serve(Object.values(names).map(asset));
        runOn('win32');
        vi.stubEnv('PORTABLE_EXECUTABLE_FILE', 'C:\\Mailcow Client.exe');
        expect((await checkForUpdates()).ready).toBe(false);
        runOn('linux');
        rmSync(path.join(mocks.userData, 'package-type'));
        expect((await checkForUpdates()).ready).toBe(false);
        runOn('linux', 'arm64');
        expect((await checkForUpdates()).ready).toBe(false);
        expect(mocks.fetch.mock.calls.every(([url]) => url === API)).toBe(true);
    });
});

describe('installation', () => {
    const prepare = async (platform: keyof typeof names) => {
        runOn(platform);
        serve([asset(names[platform])]);
        await checkForUpdates();
    };
    const spawned = (event: string, value?: unknown) => mocks.spawn.mockImplementation(() => {
        const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
        queueMicrotask(() => child.emit(event, value));
        return child;
    });

    it('starts the Windows installer in update mode and quits', async () => {
        await prepare('win32');
        spawned('spawn');
        await installUpdate();
        expect(mocks.spawn).toHaveBeenCalledExactlyOnceWith(file(names.win32), ['--updated'], { detached: true, stdio: 'ignore' });
        expect(mocks.quit).toHaveBeenCalledOnce();
    });
    it('opens the DMG and quits', async () => {
        await prepare('darwin');
        mocks.openPath.mockResolvedValue('');
        await installUpdate();
        expect(mocks.openPath).toHaveBeenCalledExactlyOnceWith(file(names.darwin));
        expect(mocks.quit).toHaveBeenCalledOnce();
    });
    it('installs the DEB with administrator approval and restarts', async () => {
        await prepare('linux');
        mocks.execFile.mockImplementation((_command, _args, _options, done) => done(null, '', ''));
        await installUpdate();
        expect(mocks.execFile.mock.calls[0].slice(0, 2)).toEqual(['/usr/bin/pkexec', ['/usr/bin/apt-get', 'install', '-y', file(names.linux)]]);
        expect(mocks.relaunch).toHaveBeenCalledOnce();
        expect(mocks.quit).toHaveBeenCalledOnce();
    });
    it.each(['win32', 'darwin', 'linux'] as const)('keeps the app open when the %s installer fails', async platform => {
        await prepare(platform);
        spawned('error', new Error('refused'));
        mocks.openPath.mockResolvedValue('refused');
        mocks.execFile.mockImplementation((_command, _args, _options, done) => done(new Error('refused')));
        await expect(installUpdate()).rejects.toThrow('refused');
        expect(mocks.relaunch).not.toHaveBeenCalled();
        expect(mocks.quit).not.toHaveBeenCalled();
    });
    it('refuses a file changed after the download', async () => {
        await prepare('win32');
        writeFileSync(file(names.win32), 'bad installer');
        await expect(installUpdate()).rejects.toThrow('changed');
        expect(mocks.spawn).not.toHaveBeenCalled();
        expect(mocks.quit).not.toHaveBeenCalled();
    });
});
