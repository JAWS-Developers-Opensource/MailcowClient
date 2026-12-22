import { externalUrl } from '../../../electron/core/external-url';

/** Contact websites come from imported cards: link only real web addresses ("example.org" included). */
export function webLink(value: string): string | undefined {
    const text = value.trim();
    return externalUrl(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/:]+:\d+(?:\/|$)/.test(text) ? text : `https://${text}`);
}
