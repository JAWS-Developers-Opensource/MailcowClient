// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SelectedEmailComponent from '../src/ui/src/components/email/SelectedEmailComponent';
import UpdateModal from '../src/ui/src/components/frame/UpdateModal';
import { formattedHtml, responseSeed, senderName, textHtml } from '../src/ui/src/components/email/messagePresentation';
import LanguageProvider from '../src/ui/src/contexts/LanguageContext';
import { ThemeProvider } from '../src/ui/src/contexts/ThemeContext';

vi.mock('../src/ui/src/components/email/ComposeEmailComponent', () => ({ default: () => null }));
afterEach(cleanup);

const corpus = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg/onload=alert(1)>', '<svg><script>alert(1)</script></svg>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>', '<a href="javascript:alert(1)">x</a>', '<form action="https://evil.test"><input name=a></form>',
    '<meta http-equiv=refresh content="0;url=https://evil.test">', '<base href="https://evil.test">', '<link rel=stylesheet href="https://evil.test/a.css">',
    '<style>@import "https://evil.test/a.css"</style>', '<p style="background:url(https://evil.test/pixel)">x</p>', '<video poster="https://evil.test/p"></video>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">', '<object data="https://evil.test"></object>',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>', '<template><img src=x onerror=alert(1)></template>',
    '<div id="electron" name="electron" class="mc-btn">x</div>', '<table background="https://evil.test/p"><tr><td>x</td></tr></table>',
];

describe('hostile message HTML', () => {
    it.each(corpus)('leaves no attribute, embed or script in %s', html => {
        const container = new DOMParser().parseFromString(formattedHtml(html), 'text/html').body;
        for (const element of container.querySelectorAll('*')) {
            expect(element.getAttributeNames()).toEqual([]);
            expect(element.localName).not.toMatch(/^(?:script|style|iframe|img|svg|math|object|embed|form|input|a|link|meta|base|video|template)$/);
        }
    });
    it('escapes plain text and forwarded headers', () => {
        expect(textHtml('<b>&\n')).toBe('&lt;b&gt;&amp;<br>');
        const { body } = responseSeed('forward', { success: true, from: '<img src=x onerror=alert(1)>', subject: '<script>', bodyHtml: corpus.join('') }, 'alex@example.test');
        expect(body).not.toMatch(/<(?:img|script|svg|iframe)/i);
    });
    it('does not let a display name with newlines add recipients', () => {
        const seed = responseSeed('reply', { success: true, from: '"Sam, evil@evil.test" <sam@example.test>' }, 'alex@example.test');
        expect(seed.to).toBe('sam@example.test');
        expect(responseSeed('reply', { success: true, from: 'a@b.test\r\nBcc: evil@evil.test' }, '').to).not.toMatch(/[\r\n]/);
        expect(senderName('"Sam" <sam@example.test>')).toBe('Sam');
    });
    it.each(corpus)('renders %s in a scriptless frame without network access', html => {
        render(<ThemeProvider><LanguageProvider><SelectedEmailComponent email={{ success: true, subject: 'x', bodyHtml: html }} /></LanguageProvider></ThemeProvider>);
        const frame = document.querySelector('iframe')!;
        expect(frame.getAttribute('sandbox')).toBe('');
        expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
        const source = new DOMParser().parseFromString(frame.getAttribute('srcdoc')!, 'text/html');
        const policy = source.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content');
        expect(policy).toContain("default-src 'none'");
        expect(policy).not.toMatch(/https?:|script-src|img-src/);
        expect(source.querySelector('script, img, svg, iframe, a, form, link, base, [onerror]')).toBeNull();
    });
});

describe('update prompt', () => {
    const show = (releaseUrl: string) => render(<LanguageProvider><UpdateModal ready={false} currentVersion="1.0.0" latestVersion="2.0.0"
        releaseUrl={releaseUrl} releaseName="" releaseNotes="" onDismiss={() => {}} /></LanguageProvider>);
    it('links only to releases of this repository', () => {
        show('https://github.com/JAWS-Developers-Opensource/MailcowClient/releases/tag/v2.0.0');
        expect(screen.getByRole('link')).toBeTruthy();
        cleanup();
        for (const url of ['https://evil.test/releases', 'javascript:alert(1)', 'https://github.com/evil/MailcowClient/releases/tag/v2',
            'https://github.com.evil.test/JAWS-Developers-Opensource/MailcowClient/releases', 'https://github.com/JAWS-Developers-Opensource/MailcowClient/releases@evil.test']) {
            show(url);
            expect(screen.queryByRole('link')).toBeNull();
            cleanup();
        }
    });
});
