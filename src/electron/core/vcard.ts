import ICAL from 'ical.js';

export type ContactFields = {
    firstName: string; lastName: string; email: string;
    phone?: string; company?: string; notes?: string; title?: string; birthday?: string;
    address?: string; city?: string; country?: string; website?: string;
};

function card(data: string) {
    if (typeof data !== 'string' || data.length > 2_000_000) throw new Error('Invalid or oversized vCard.');
    const c = new ICAL.Component(ICAL.parse(data));
    if (c.name !== 'vcard' || !['3.0', '4.0'].includes(String(c.getFirstPropertyValue('version')))) throw new Error('Expected a vCard 3.0 or 4.0 contact.');
    return c;
}
type Card = ReturnType<typeof card>;
const val = (c: Card, name: string) => String(c.getFirstPropertyValue(name) ?? '');
const structured = (c: Card, name: string): string[] => {
    const v = c.getFirstProperty(name)?.toJSON()[3];
    return Array.isArray(v) ? v.slice() : v ? [String(v)] : [];
};
export function parseVCard(data: string) {
    const c = card(data), n = structured(c, 'n'), adr = structured(c, 'adr'), fn = val(c, 'fn');
    const firstName = n[1] ?? fn.split(' ')[0] ?? '', lastName = n[0] ?? fn.split(' ').slice(1).join(' ');
    const emails = c.getAllProperties('email').map(p => String(p.getFirstValue()));
    return { uid: val(c, 'uid'), displayName: fn || `${firstName} ${lastName}`.trim(),
        firstName, lastName, emails, email: emails[0] ?? '', phone: val(c, 'tel'), company: structured(c, 'org')[0] ?? '',
        notes: val(c, 'note'), title: val(c, 'title'), birthday: val(c, 'bday'), address: adr[2] ?? '', city: adr[3] ?? '',
        country: adr[6] ?? '', website: val(c, 'url') };
}

export function splitVCards(input: string): string[] {
    if (typeof input !== 'string' || input.length > 5_000_000) throw new Error('vCard import exceeds 5 MB.');
    const data = input.trim().replace(/^\uFEFF/, '');
    const blocks = [...data.matchAll(/^BEGIN:VCARD\r?$\n[\s\S]*?^END:VCARD\r?$/gim)];
    if (!blocks.length || blocks.length > 1000 || data.replace(/^BEGIN:VCARD\r?$\n[\s\S]*?^END:VCARD\r?$/gim, '').trim()) throw new Error('Invalid vCard file.');
    return blocks.map(([raw]) => { parseVCard(raw); return raw.trim(); });
}

export function withContactUid(data: string, uid: string) {
    const c = card(data);
    c.updatePropertyWithValue('uid', uid);
    return c.toString();
}

export function saveVCard(fields: ContactFields, uid: string, original?: string) {
    const c = original ? card(original) : new ICAL.Component('vcard');
    if (!original) {
        c.addPropertyWithValue('version', '3.0');
        c.addPropertyWithValue('uid', uid);
    }
    if (!fields.firstName?.trim() && !fields.lastName?.trim() && !fields.email?.trim()) throw new Error('Provide a contact name or email.');
    const old = original ? parseVCard(original) : undefined;
    const updateStructured = (name: string, length: number, patch: Record<number, string>) => {
        const parts = structured(c, name);
        while (parts.length < length) parts.push('');
        Object.assign(parts, patch);
        c.updatePropertyWithValue(name, parts);
    };
    if (!old || old.firstName !== fields.firstName || old.lastName !== fields.lastName) {
        updateStructured('n', 5, { 0: fields.lastName, 1: fields.firstName });
        c.updatePropertyWithValue('fn', `${fields.firstName} ${fields.lastName}`.trim() || fields.email);
    }
    if (fields.company !== undefined && (old?.company ?? '') !== fields.company) updateStructured('org', 1, { 0: fields.company });
    const adr: Record<number, string> = {};
    for (const [field, i] of [['address', 2], ['city', 3], ['country', 6]] as const) {
        if (fields[field] !== undefined && (old?.[field] ?? '') !== fields[field]) adr[i] = fields[field]!;
    }
    if (Object.keys(adr).length) updateStructured('adr', 7, adr);
    for (const [field, key] of [['email', 'email'], ['phone', 'tel'], ['notes', 'note'], ['title', 'title'], ['website', 'url'], ['birthday', 'bday']] as const) {
        const v = fields[field];
        if (v === undefined || v === (old?.[field] ?? '')) continue;
        if (!v) { c.removeProperty(key); continue; }
        if (key === 'bday') {
            if (!/^\d{4}-\d\d-\d\d$/.test(v)) throw new Error('Invalid birthday.');
            const p = c.getFirstProperty(key) ?? c.addProperty(new ICAL.Property(key));
            p.resetType('date');
            p.setValue(v);
        } else c.updatePropertyWithValue(key, v);
    }
    return c.toString();
}

export function contactDuplicate(incoming: ReturnType<typeof parseVCard>, existing: readonly ReturnType<typeof parseVCard>[]) {
    const byUid = existing.findIndex(c => !!incoming.uid && c.uid === incoming.uid);
    return byUid >= 0 ? byUid : existing.findIndex(c => !!incoming.email && c.emails.some(e => incoming.emails.some(i => i.toLowerCase() === e.toLowerCase())));
}
