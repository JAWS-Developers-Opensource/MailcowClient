import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('electron', () => ({ app: { isPackaged: true, getVersion: () => '1.2.3' }, net: { fetch: mocks.fetch } }));
import { checkForUpdates } from '../src/electron/updater';

const release = (tag_name: string) => Response.json({ tag_name, html_url: 'https://github.com/x', name: null, body: null });
beforeEach(() => { mocks.fetch.mockReset(); });

it.each([['v1.2.4', true], ['v1.10.0', true], ['2.0.0', true], ['v1.2.3', false], ['v1.2.2', false], ['v0.9.9', false], ['garbage', false]])('compares %s numerically', async (tag, newer) => {
    mocks.fetch.mockResolvedValue(release(tag));
    expect(await checkForUpdates()).toMatchObject({ updateAvailable: newer, currentVersion: '1.2.3', releaseNotes: '' });
    expect(mocks.fetch.mock.calls[0][0]).toBe('https://api.github.com/repos/JAWS-Developers-Opensource/MailcowClient/releases/latest');
});
it('treats a missing release as current but surfaces other failures', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect((await checkForUpdates()).updateAvailable).toBe(false);
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(checkForUpdates()).rejects.toThrow('500');
});
