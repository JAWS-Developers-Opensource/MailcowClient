import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const pkg = read('package.json'), builder = read('electron-builder.json'), lock = read('package-lock.json');

describe('packaged application', () => {
    it('ships only compiled output', () => {
        // electron-builder silently ignores electron-builder.json, and its allowlist, if package.json has "build".
        expect(pkg).not.toHaveProperty('build');
        expect(builder.files).toEqual(['dist-electron', 'dist-react']);
    });
    it('disables Electron features that let other programs run code as this app', () => {
        expect(builder.electronFuses).toMatchObject({
            runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
            enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true,
        });
        expect(builder.asar).not.toBe(false);
    });
});

describe('dependency supply chain', () => {
    const packages = Object.entries(lock.packages as Record<string, { version?: string; resolved?: string; integrity?: string; link?: boolean }>).filter(([name]) => name);
    it('locks every package to the public npm registry with a strong hash', () => {
        const unsafe = packages.filter(([, item]) => item.link || !item.resolved?.startsWith('https://registry.npmjs.org/') || !item.integrity?.startsWith('sha512-'));
        expect(unsafe.map(([name]) => name)).toEqual([]);
    });
    it('uses registry version ranges and no install hooks', () => {
        for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) expect(range, name).toMatch(/^[~^]?\d+\.\d+\.\d+$/);
        for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) expect(pkg.scripts).not.toHaveProperty(hook);
        expect(existsSync(new URL('../.npmrc', import.meta.url))).toBe(false);
    });
});
