import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:4174'
const electronOnly = process.argv.some((arg, index) => arg === '--project=electron' ||
    (arg === '--project' && process.argv[index + 1] === 'electron'))

export default defineConfig({
    testDir: './tests/e2e',
    forbidOnly: !!process.env.CI,
    retries: 0,
    workers: 1,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL: origin, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', reducedMotion: 'reduce',
        screenshot: 'only-on-failure', trace: 'retain-on-failure', viewport: { width: 1280, height: 800 },
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined },
    },
    expect: { toHaveScreenshot: { stylePath: './tests/e2e/screenshot.css', animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.015 } },
    projects: [
        { name: 'preview', testMatch: '**/preview.spec.ts' },
        { name: 'electron', testMatch: '**/electron*.spec.ts' },
    ],
    webServer: electronOnly ? undefined : {
        command: 'npm run build:preview && npm exec -- vite preview --mode preview --host 127.0.0.1 --port 4174 --strictPort',
        url: origin,
        reuseExistingServer: false,
        timeout: 120_000,
    },
})
