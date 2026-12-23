import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
// Each line must be reported by the named rule; `allowed` must stay clean.
const forbidden: [file: string, rule: string, code: string][] = [
    ['src/ui/html.tsx', 'security(no-unsafe-syntax)', 'export const a = <p dangerouslySetInnerHTML={{ __html: "x" }} />;'],
    ['src/ui/inner.ts', 'security(no-unsafe-syntax)', 'document.body.innerHTML = "x";'],
    ['src/ui/outer.ts', 'security(no-unsafe-syntax)', 'document.body.outerHTML = "x";'],
    ['src/ui/adjacent.ts', 'security(no-unsafe-syntax)', 'document.body.insertAdjacentHTML("beforeend", "x");'],
    ['src/electron/tls.ts', 'security(no-unsafe-syntax)', 'export const a = { rejectUnauthorized: false };'],
    ['src/electron/node.ts', 'security(no-unsafe-syntax)', 'export const a = { nodeIntegration: true };'],
    ['src/electron/webview.ts', 'security(no-unsafe-syntax)', 'export const a = { webviewTag: true };'],
    ['src/electron/insecure.ts', 'security(no-unsafe-syntax)', 'export const a = { allowRunningInsecureContent: true };'],
    ['src/electron/isolation.ts', 'security(no-unsafe-syntax)', 'export const a = { contextIsolation: false };'],
    ['src/electron/sandbox.ts', 'security(no-unsafe-syntax)', 'export const a = { sandbox: false };'],
    ['src/electron/web.ts', 'security(no-unsafe-syntax)', 'export const a = { webSecurity: false };'],
    ['src/electron/preload.cts', 'security(no-unsafe-syntax)', 'export const a = Math.random();'],
    ['src/ui/eval.ts', 'eslint(no-eval)', 'eval("1");'],
    ['src/ui/timer.ts', 'eslint(no-implied-eval)', 'setTimeout("x()", 1);'],
    ['src/ui/function.ts', 'eslint(no-new-func)', 'export const a = new Function("return 1");'],
    ['src/ui/url.ts', 'eslint(no-script-url)', 'export const a = "javascript:void(0)";'],
    ['src/electron/ipc.ts', 'eslint(no-restricted-imports)', 'import { ipcMain } from "electron"; ipcMain.on("x", () => {});'],
];
const allowed: [file: string, code: string][] = [
    ['src/electron/utils.ts', 'import { ipcMain } from "electron"; ipcMain.on("x", () => {});'],
    ['src/electron/safe.ts', 'export const a = { rejectUnauthorized: true, nodeIntegration: false, contextIsolation: true, sandbox: true };'],
];

describe('security lint rules', () => {
    let directory: string;
    let reports: { filename: string; code: string; severity: string }[];

    beforeAll(() => {
        directory = mkdtempSync(join(tmpdir(), 'lint-policy-'));
        for (const name of ['.oxlintrc.json', 'oxlint-security.js']) copyFileSync(join(root, name), join(directory, name));
        writeFileSync(join(directory, 'package.json'), '{"type":"module"}');
        for (const [file, code] of [...forbidden.map(([name, , text]) => [name, text]), ...allowed]) {
            mkdirSync(dirname(join(directory, file)), { recursive: true });
            writeFileSync(join(directory, file), `${code}\n`);
        }
        const run = spawnSync(process.execPath, [join(root, 'node_modules/oxlint/bin/oxlint'), '--format=json'], { cwd: directory, encoding: 'utf8' });
        expect(run.stdout, run.stderr).toContain('"diagnostics"');
        reports = JSON.parse(run.stdout).diagnostics;
    }, 30_000);
    afterAll(() => rmSync(directory, { recursive: true, force: true }));

    const found = (file: string) => reports.filter(report => report.filename.replaceAll('\\', '/').endsWith(file))
        .map(({ code, severity }) => `${severity} ${code}`);

    it.each(forbidden)('%s is rejected by %s', (file, rule) => expect(found(file)).toContain(`error ${rule}`));
    it.each(allowed)('%s is accepted', file => expect(found(file)).toEqual([]));
});
