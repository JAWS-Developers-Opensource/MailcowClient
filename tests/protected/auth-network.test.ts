import { afterEach, describe, expect, it, vi } from 'vitest';
import { boundedRequest } from '../../src/electron/core/auth-net';

afterEach(() => vi.unstubAllGlobals());

describe('authenticated discovery network boundaries', () => {
    it('follows same-origin redirects without forwarding credentials to a different origin', async () => {
        const fetcher = vi.fn()
            .mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: '/dav/' } }))
            .mockResolvedValueOnce(new Response('ok'));
        vi.stubGlobal('fetch', fetcher);
        const result = await boundedRequest(new URL('https://mail.example.test/start'), {
            headers: { Authorization: 'Basic fixture' },
        }, 1);
        expect(result).toMatchObject({ body: 'ok', url: 'https://mail.example.test/dav/' });
        expect(fetcher).toHaveBeenCalledTimes(2);
        expect(fetcher.mock.calls[1][1]).toMatchObject({
            headers: { Authorization: 'Basic fixture' }, redirect: 'manual', credentials: 'omit',
        });

        fetcher.mockReset().mockResolvedValue(new Response(null, {
            status: 307, headers: { Location: 'https://other.example.test/collect' },
        }));
        await expect(boundedRequest(new URL('https://mail.example.test/start'), {
            headers: { Authorization: 'Basic fixture' },
        }, 1)).rejects.toThrow('auth/trust');
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('rejects oversized responses and reports user cancellation', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('123456')));
        await expect(boundedRequest(new URL('https://mail.example.test/'), {}, 0, 5))
            .rejects.toThrow('auth/discovery');

        const controller = new AbortController();
        controller.abort();
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('aborted')));
        await expect(boundedRequest(new URL('https://mail.example.test/'), { signal: controller.signal }))
            .rejects.toThrow('auth/cancelled');
    });
});
