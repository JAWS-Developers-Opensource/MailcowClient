import { _electron as electron, expect, test } from '@playwright/test'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'

test('desktop artifact fails closed when opened without the preload', async ({ context, page }) => {
    const root = path.resolve('dist-react')
    const files = new Map([['/', path.join(root, 'index.html')]])
    for (const name of await readdir(path.join(root, 'assets'))) {
        files.set(`/assets/${name}`, path.join(root, 'assets', name))
    }
    // Serve only the built assets to this context; never resolve the fictional host.
    await context.route('**/*', route => {
        const url = new URL(route.request().url())
        const file = url.origin === 'https://desktop.invalid' && files.get(url.pathname)
        return file ? route.fulfill({ path: file }) : route.abort()
    })
    for (const file of files.values()) {
        if (file.endsWith('.js')) expect(await readFile(file, 'utf8')).not.toContain('Demo - fictional data')
    }
    await page.goto('https://desktop.invalid/')
    await expect(page.getByRole('heading', { name: 'Desktop connection unavailable' })).toBeVisible()
    await expect(page.getByText('Demo - fictional data')).toHaveCount(0)
    expect(await page.evaluate(() => typeof window.electron)).toBe('undefined')
})

test('isolated desktop opens onboarding with its real preload bridge', async () => {
    const testInfo = test.info()
    const profile = testInfo.outputPath('profile')
    await mkdir(profile)
    const app = await electron.launch({
        args: ['.', '--disable-background-networking'],
        env: {
            ...process.env, NODE_ENV: 'test',
            MAILCOW_TEST_PROFILE: profile, MAILCOW_SKIP_UPDATE_CHECK: '1',
        },
        timeout: 20_000,
    })
    try {
        expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(path.resolve(profile))
        const page = await app.firstWindow()
        await expect(page.getByRole('heading', { name: /Connect to Mailcow/i })).toBeVisible()
        expect(page.url()).toMatch(/^file:/)
        const version = await page.evaluate(() => window.electron.getAppVersion())
        expect(version).toBe(await app.evaluate(({ app }) => app.getVersion()))
        expect(await page.evaluate(() => window.electron.auth.accounts())).toEqual([])
        expect(await page.evaluate(() => window.electron.mail.folders())).toMatchObject({
            success: false, folders: [], error: 'auth/reauth',
        })
        await expect(page.evaluate(() => window.electron.desktop.getPreferences())).rejects.toThrow('auth/reauth')
        await expect(page.evaluate(() => window.electron.sieve.load())).rejects.toThrow('auth/reauth')
        await expect(page.evaluate(() => window.electron.davCalendars())).rejects.toThrow('auth/reauth')
        await expect(page.getByText('Demo - fictional data')).toHaveCount(0)
        await expect(page.getByRole('button', { name: /discover services/i })).toBeVisible()
        await testInfo.attach('desktop-onboarding', { body: await page.screenshot(), contentType: 'image/png' })
    } finally {
        await app.close()
        await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
    }
})
