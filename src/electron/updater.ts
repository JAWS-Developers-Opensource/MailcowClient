import { app, net, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import Logger from './helpers/Logger.js';

const REPOSITORY = 'https://github.com/JAWS-Developers-Opensource/MailcowClient';
const RELEASES_API = 'https://api.github.com/repos/JAWS-Developers-Opensource/MailcowClient/releases/latest';
const CHECK_TIMEOUT = 30_000;
const STALL_TIMEOUT = 60_000;

type Installer = { file: string; url: string; size: number; sha256: string };
type Release = {
    tag_name: string;
    name: string | null;
    body: string | null;
    html_url: string;
    draft?: boolean;
    prerelease?: boolean;
    assets?: { name: string; size: number; digest?: string | null; browser_download_url: string }[];
};

let checking: Promise<UpdateInfo> | undefined;
let downloaded: Installer | undefined;

/**
 * Compares the running version with the latest stable GitHub release and, when it is newer,
 * downloads its installer. Nothing is installed until installUpdate().
 */
export function checkForUpdates(): Promise<UpdateInfo> {
    checking ??= check().finally(() => { checking = undefined; });
    return checking;
}

async function check(): Promise<UpdateInfo> {
    const currentVersion = app.getVersion();
    const current: UpdateInfo = {
        updateAvailable: false, ready: false, currentVersion, latestVersion: currentVersion,
        releaseUrl: '', releaseName: '', releaseNotes: '',
    };
    if (!app.isPackaged && process.env.MAILCOW_SKIP_UPDATE_CHECK === '1') return current;

    const response = await net.fetch(RELEASES_API, {
        headers: {
            'User-Agent': `MailcowClient/${currentVersion}`,
            'Accept': 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(CHECK_TIMEOUT),
    });
    // 404 means that no stable release has been published yet.
    if (response.status === 404) return current;
    if (!response.ok) throw new Error(`GitHub API responded with ${response.status}`);

    const release = await response.json() as Release;
    const latestVersion = release.tag_name.replace(/^v/, '');
    if (release.draft || release.prerelease || !isNewerVersion(latestVersion, currentVersion)) {
        // Also removes the installer of the update that is now running.
        await rm(updatesDirectory(), { recursive: true, force: true }).catch(() => undefined);
        return current;
    }

    downloaded = undefined;
    try {
        const installer = await findInstaller(release, latestVersion);
        if (installer) {
            await download(installer);
            downloaded = installer;
        }
    } catch (error) {
        Logger.warn(`Could not download the update: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    return {
        updateAvailable: true,
        ready: downloaded !== undefined,
        currentVersion,
        latestVersion,
        releaseUrl: release.html_url,
        releaseName: release.name ?? release.tag_name,
        releaseNotes: release.body ?? '',
    };
}

/** Runs the downloaded installer and quits. Rejects, leaving the app open, if it can't start or is refused. */
export async function installUpdate(): Promise<void> {
    if (!downloaded) throw new Error('No update is ready to install.');
    const { file, sha256 } = downloaded;
    if (await hashFile(file) !== sha256) {
        downloaded = undefined;
        throw new Error('The downloaded update has changed.');
    }
    if (process.platform === 'win32') {
        // The installer waits for this process to end, and asks for elevation itself when it needs it.
        const child = spawn(file, ['--updated'], { detached: true, stdio: 'ignore' });
        await new Promise<void>((resolve, reject) => {
            child.once('spawn', resolve);
            child.once('error', reject);
        });
        child.unref();
    } else if (process.platform === 'darwin') {
        const error = await shell.openPath(file);
        if (error) throw new Error(error);
    } else {
        await promisify(execFile)('/usr/bin/pkexec', ['/usr/bin/apt-get', 'install', '-y', file], { maxBuffer: 16 * 1024 * 1024 });
        app.relaunch();
    }
    app.quit();
}

export function getAppVersion(): string {
    return app.getVersion();
}

function updatesDirectory(): string {
    return path.join(app.getPath('userData'), 'updates');
}

/** The release file for the way this copy was installed, if it can be updated in place. */
async function installerName(version: string): Promise<string | undefined> {
    if (!app.isPackaged) return;
    const target = `${process.platform}-${process.arch}`;
    if (target === 'win32-x64' && !process.env.PORTABLE_EXECUTABLE_FILE) return `Mailcow.Client.Setup.${version}.exe`;
    if (target === 'darwin-arm64') return `Mailcow.Client-${version}-arm64.dmg`;
    if (target === 'linux-x64') {
        // electron-builder writes this file only into packages such as the DEB.
        const type = await readFile(path.join(process.resourcesPath, 'package-type'), 'utf8').catch(() => '');
        if (type.trim() === 'deb') return `mailcowclient_${version}_amd64.deb`;
    }
}

async function findInstaller(release: Release, version: string): Promise<Installer | undefined> {
    const name = await installerName(version);
    const asset = name && release.assets?.find(item => item.name === name);
    if (!asset) return;
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? '')?.[1];
    if (!sha256 || !asset.browser_download_url.startsWith(`${REPOSITORY}/releases/download/`)) return;
    return { file: path.join(updatesDirectory(), name), url: asset.browser_download_url, size: asset.size, sha256 };
}

async function hashFile(file: string): Promise<string | undefined> {
    const hash = createHash('sha256');
    try {
        for await (const chunk of createReadStream(file)) hash.update(chunk);
    } catch { return; }
    return hash.digest('hex');
}

async function download({ file, url, size, sha256 }: Installer): Promise<void> {
    // Kept from an earlier session in which the user chose "Later".
    if (await hashFile(file) === sha256) return;
    const directory = path.dirname(file);
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true, mode: 0o700 });

    const stalled = new AbortController();
    const abort = () => stalled.abort(new Error('the download stalled'));
    let timer = setTimeout(abort, STALL_TIMEOUT);
    try {
        const response = await net.fetch(url, { signal: stalled.signal });
        if (!response.ok || !response.body) throw new Error(`the server responded with ${response.status}`);
        const output = await open(file, 'wx', 0o600);
        const reader = response.body.getReader();
        try {
            let received = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                clearTimeout(timer);
                timer = setTimeout(abort, STALL_TIMEOUT);
                received += value.byteLength;
                if (received > size) throw new Error('the file is larger than expected');
                await output.writeFile(value);
            }
        } finally {
            await reader.cancel().catch(() => undefined);
            await output.close();
        }
        if (await hashFile(file) !== sha256) throw new Error('the checksum does not match');
    } catch (error) {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/** Compares major.minor.patch; a stable version also replaces its own pre-releases. */
function isNewerVersion(candidate: string, current: string): boolean {
    const next = /^(\d+)\.(\d+)\.(\d+)$/.exec(candidate);
    const installed = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(current);
    if (!next || !installed) return false;
    for (let part = 1; part <= 3; part++) {
        const difference = Number(next[part]) - Number(installed[part]);
        if (difference) return difference > 0;
    }
    return installed[4] !== undefined;
}
