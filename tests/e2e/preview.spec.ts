import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page, type TestInfo } from '@playwright/test'

// Every test fails on unintended external traffic, renderer data requests or JS exceptions.
const test = base.extend<{ isolated: void }>({
    isolated: [async ({ context, page, baseURL }, use) => {
        const unexpected: string[] = []
        // Removes the API instead of using `serviceWorkers: 'block'`, whose own script throws inside the
        // sandboxed mail frame and would be reported below as an application error.
        await context.addInitScript(() => { Reflect.deleteProperty(Navigator.prototype, 'serviceWorker') })
        context.on('serviceworker', worker => unexpected.push(worker.url()))
        await context.route('**/*', route => {
            const request = route.request()
            if (new URL(request.url()).origin !== baseURL || request.method() !== 'GET' ||
                ['xhr', 'fetch', 'websocket', 'eventsource'].includes(request.resourceType())) {
                unexpected.push(`${request.method()} ${request.url()}`)
                return route.abort()
            }
            return route.continue()
        })
        page.on('pageerror', error => unexpected.push(error.message))
        page.on('websocket', socket => unexpected.push(socket.url()))
        await page.clock.setFixedTime(new Date('2026-03-12T12:00:00Z'))
        await use()
        expect(unexpected).toEqual([])
    }, { auto: true }],
})

async function openInbox(page: Page) {
    await page.goto('/')
    await expect(page.getByText('Demo - fictional data', { exact: true })).toBeVisible()
    await expect(page.getByText('A map for the spring walk', { exact: true })).toBeVisible()
}

async function audit(page: Page, name: string, info: TestInfo) {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    await info.attach(`axe-${name}`, { contentType: 'application/json', body: JSON.stringify(violations, null, 2) })
    expect(violations.map(issue => ({ rule: issue.id, targets: issue.nodes.map(node => node.target) }))).toEqual([])
}

test('preview never replaces an existing preload bridge', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'electron', { value: Object.freeze({}) }))
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'This demo requires a web browser.' })).toBeVisible()
    await expect(page.getByText('Demo - fictional data')).toHaveCount(0)
})

test('search and flag a message without changing a real mailbox', async ({ page }) => {
    await openInbox(page)
    const search = page.getByRole('searchbox', { name: 'Search this folder' })
    await search.fill('spring walk')
    await search.press('Enter')
    await expect(page.getByText('Notes from the studio', { exact: true })).toHaveCount(0)
    const row = page.getByRole('button', { name: /A map for the spring walk/ })
    await row.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Flag message', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Remove flag', exact: true })).toBeVisible()
    await page.reload()
    await row.click()
    await expect(page.getByRole('button', { name: 'Flag message', exact: true })).toBeVisible()
})

test('browse fictional mail, calendar and contacts; setup never collects credentials', async ({ page }, info) => {
    await openInbox(page)
    await page.getByText('A map for the spring walk', { exact: true }).click()
    const reader = page.locator('iframe.email-iframe')
    await expect(reader).toHaveAttribute('sandbox', '')
    await expect(reader.contentFrame().getByText(/fictional route starts at the library/)).toBeVisible()
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page.getByText('Community walk', { exact: true }).first()).toBeVisible()
    await info.attach('calendar', { body: await page.screenshot(), contentType: 'image/png' })
    await page.getByRole('link', { name: 'Contacts', exact: true }).click()
    await expect(page.getByText('Riley Chen', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Sam Rivera', { exact: true }).first()).toBeVisible()
    await info.attach('contacts', { body: await page.screenshot(), contentType: 'image/png' })
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.locator('input[type=password]')).toHaveCount(0)
    await page.goto('/#/auth?add=1')
    await expect(page.getByRole('heading', { name: 'Account setup is unavailable in this demo' })).toBeVisible()
    await expect(page.locator('form, input')).toHaveCount(0)
    await page.getByRole('link', { name: 'Return to mail' }).click()
    await expect(page.getByText('A map for the spring walk', { exact: true })).toBeVisible()
})

test('settings keyboard navigation, offline recovery, one-shot failure and saved theme', async ({ page }, info) => {
    await page.goto('/#/settings')
    const load = page.getByRole('button', { name: 'Load filters' })
    await expect(load).toBeVisible()
    const simulation = page.getByRole('combobox', { name: 'Simulation' })
    await page.keyboard.press('Tab')
    await expect(simulation).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Skip to content' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
    await audit(page, 'settings', info)
    await simulation.selectOption('offline')
    await load.click()
    await expect(page.getByRole('alert')).toContainText('Demo is offline')
    await simulation.selectOption('error')
    await load.click()
    await expect(page.getByRole('alert')).toContainText('Simulated demo error')
    await expect(simulation).toHaveValue('online')
    await load.click()
    await expect(page.getByRole('checkbox', { name: 'Automatic reply' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

for (const mode of ['light', 'dark'] as const) {
    test(`inbox accessibility and layout in ${mode} mode`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' })
        if (mode === 'dark') await page.setViewportSize({ width: 1024, height: 720 })
        await openInbox(page)
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
        await audit(page, `inbox-${mode}`, info)
        await expect(page).toHaveScreenshot(`inbox-${mode}.png`)
    })
}
