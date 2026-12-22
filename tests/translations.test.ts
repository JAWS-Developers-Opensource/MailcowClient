import { describe, expect, it } from 'vitest';
import { onboarding } from '../src/ui/src/pages/Auth/copy';
import { translations } from '../src/ui/src/contexts/LanguageContext';

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
describe.each([['interface', translations], ['onboarding', onboarding]] as [string, Record<string, Record<string, unknown>>][])('%s translations', (_name, copy) => {
    it.each(['it', 'de'])('%s has the same keys and placeholders as English', language => {
        expect(Object.keys(copy[language]).sort()).toEqual(Object.keys(copy.en).sort());
        for (const [key, value] of Object.entries(copy.en)) {
            const translated = copy[language][key];
            expect(typeof translated, key).toBe(typeof value);
            if (typeof value !== 'string' || typeof translated !== 'string') continue;
            expect(!translated.trim(), key).toBe(!value.trim());
            expect(placeholders(translated), key).toEqual(placeholders(value));
        }
    });
});
