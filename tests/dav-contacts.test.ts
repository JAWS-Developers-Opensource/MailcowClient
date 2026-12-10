import { describe, expect, it } from 'vitest';
import { contactDuplicate, parseVCard, saveVCard, splitVCards, withContactUid } from '../src/electron/core/vcard';

const raw = 'BEGIN:VCARD\r\nVERSION:3.0\r\nUID:id-1\r\nN:Family;Given;Middle;Dr.;III\r\nFN:Dr. Given Family\r\nORG:Lab;Department\r\nitem1.EMAIL;TYPE=HOME:one@example.test\r\nEMAIL;TYPE=WORK:two@example.test\r\nADR;TYPE=HOME:PO;Building;Street;City;State;ZIP;Country\r\nNOTE:Line\\none with\\, punctuation\r\nX-UNKNOWN:保\r\n 存\r\nEND:VCARD';
describe('CardDAV contact editing and import', () => {
    it('preserves groups, other addresses, structured components, escaped text and folded Unicode', () => {
        const before = parseVCard(raw);
        expect(before.notes).toBe('Line\none with, punctuation');
        expect(before.emails).toEqual(['one@example.test','two@example.test']);
        const data = saveVCard({...before, email:'updated@example.test',city:'New; City',company:'New Lab',notes:'Ciao,\nGrüße'},before.uid,raw);
        expect(data).toContain('FN:Dr. Given Family');
        expect(data).toContain('ITEM1.EMAIL;TYPE=HOME:updated@example.test');
        expect(data).toContain('EMAIL;TYPE=WORK:two@example.test');
        expect(data).toContain('X-UNKNOWN:保存');
        expect(data).toContain('ORG:New Lab;Department');
        expect(data).toContain('State;ZIP;Country');
        expect(parseVCard(data)).toMatchObject({ uid:'id-1', notes:'Ciao,\nGrüße', city:'New; City' });
    });
    it('previews multi-card input, finds duplicates by UID or alternate email and preserves existing UID on replacement', () => {
        const data = saveVCard({firstName:'Sam',lastName:'Test',email:'TWO@example.test',birthday:'2000-12-10', website:'https://example.test'}, 'other');
        expect(splitVCards(raw+'\r\n'+data)).toHaveLength(2);
        expect(parseVCard(data).birthday).toBe('2000-12-10');
        expect(contactDuplicate(parseVCard(data), [parseVCard(raw)])).toBe(0);
        expect(parseVCard(withContactUid(data,'id-1')).uid).toBe('id-1');
        expect(() => splitVCards('junk\r\n'+data)).toThrow();
        expect(() => saveVCard({firstName:'', lastName:'',email:''}, 'x')).toThrow();
    });
});
