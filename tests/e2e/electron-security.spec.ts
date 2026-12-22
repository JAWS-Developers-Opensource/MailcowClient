import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdir, rm } from 'node:fs/promises'

// These run against the real compiled application, not mocks of Electron.
let app: ElectronApplication, page: Page, profile: string

test.beforeEach(async () => {
    profile = test.info().outputPath('profile')
    await mkdir(profile)
    app = await electron.launch({
        args: ['.', '--disable-background-networking'],
        env: { ...process.env, NODE_ENV: 'test', MAILCOW_TEST_PROFILE: profile, MAILCOW_SKIP_UPDATE_CHECK: '1' },
        timeout: 20_000,
    })
    page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: /Connect to Mailcow/i })).toBeVisible()
})
test.afterEach(async () => {
    await app.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
})

test('renderer has no Node.js access and only the documented bridge', async () => {
    expect(await page.evaluate(() => ['require', 'process', 'module', 'Buffer', 'ipcRenderer'].filter(name => name in window))).toEqual([])
    expect(await page.evaluate(() => {
        try { (window as unknown as { electron: unknown }).electron = {} } catch { /* read-only is also fine */ }
        return typeof window.electron.auth.accounts
    })).toBe('function')
})

test('content security policy blocks inline scripts, eval and remote requests', async () => {
    const result = await page.evaluate(async () => {
        const violations: string[] = []
        document.addEventListener('securitypolicyviolation', event => violations.push(event.effectiveDirective))
        const script = document.createElement('script')
        script.textContent = 'window.__inlineRan = true'
        document.body.append(script)
        const image = document.createElement('img')
        image.src = 'https://tracking.invalid/pixel'
        document.body.append(image)
        const fetched = await fetch('https://tracking.invalid/').then(() => true, () => false)
        await new Promise(resolve => setTimeout(resolve, 200))
        return { ran: '__inlineRan' in window, fetched, violations: [...new Set(violations)].sort() }
    })
    expect(result).toEqual({ ran: false, fetched: false, violations: ['connect-src', 'img-src', 'script-src-elem'] })
})

test('the window cannot navigate away, open children or gain permissions', async () => {
    // Replace the browser hand-off so the test never opens anything on the host.
    await app.evaluate(({ shell }) => {
        const opened: string[] = []
        Object.assign(globalThis, { opened })
        shell.openExternal = async url => { opened.push(url) }
    })
    const url = page.url()
    await page.evaluate(() => {
        for (const link of ['https://example.test/', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:secret@example.test/']) window.open(link)
        location.href = 'https://example.test/'
    })
    await page.waitForTimeout(500)
    expect(page.url()).toBe(url)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    expect(await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://example.test/'])
    expect(await page.evaluate(async () => (await navigator.permissions.query({ name: 'geolocation' })).state)).toBe('denied')
    expect(await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', () => 'denied'))).toBe('denied')
})

test('malformed IPC input is rejected by the main process', async () => {
    const results = await page.evaluate(async () => {
        const { auth, mail } = window.electron
        const outcome = (run: Promise<unknown>) => run.then(value => JSON.stringify(value), (error: Error) => error.message)
        return Promise.all([
            outcome(auth.password({ ticket: 'forged', trustHosts: [], password: 'x' })),
            outcome(auth.switchAccount({ id: '../../etc/passwd' })),
            outcome(auth.discover({ email: 'a@b.test', host: 'evil.test/path?x' })),
            outcome(mail.body({ folder: 'INBOX\r\nA1 LOGOUT', uid: 1 })),
            outcome(mail.saveAttachment({ id: '/etc/passwd' })),
        ])
    })
    for (const result of results) expect(result).toMatch(/auth\/|"success":false/)
})
