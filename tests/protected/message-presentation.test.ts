// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formattedHtml, responseSeed } from '../../src/ui/src/components/email/messagePresentation';

describe('untrusted message presentation', () => {
    it('preserves formatting while stripping executable and tracking content', () => {
        const html = formattedHtml('<p onclick="alert(1)">Hello <strong>team</strong></p>' +
            '<img src="https://tracking.example.test/pixel"><a href="javascript:alert(1)">link</a>' +
            '<svg onload="alert(1)"></svg><script>alert(1)</script>');
        const container = document.createElement('div');
        container.innerHTML = html;
        expect(container.textContent).toBe('Hello teamlink');
        expect(container.querySelector('strong')?.textContent).toBe('team');
        expect(container.querySelector('script, img, svg, a, [onclick], [href], [src]')).toBeNull();
    });

    it('deduplicates reply-all recipients and excludes the current mailbox', () => {
        const seed = responseSeed('replyAll', {
            success: true, from: 'Sam <sam@example.test>', to: 'Alex <alex@example.test>, sam@example.test',
            cc: 'SAM@example.test, team@example.test', subject: 'Status', messageId: '<one@example.test>',
            references: ['<root@example.test>', '<one@example.test>'],
        }, 'alex@example.test');
        expect(seed).toMatchObject({
            to: 'sam@example.test', cc: 'team@example.test', subject: 'Re: Status',
            inReplyTo: '<one@example.test>', references: ['<root@example.test>', '<one@example.test>'],
        });
    });
});
