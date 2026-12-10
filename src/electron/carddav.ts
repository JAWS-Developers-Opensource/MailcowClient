import type { DAVAddressBook, DAVVCard } from 'tsdav';
import { DavSession, activeRef, resourceRef, savedDavAccounts } from './davTransport.js';
import type { DavCollection, DavResource, DavTarget } from './core/davTypes.js';
import { contactDuplicate, parseVCard, saveVCard, withContactUid } from './core/vcard.js';

// ─── Connection ───────────────────────────────────────────────────────────────

export const createCardDavConn = async () => {
    await DavSession.open(await activeRef(), 'carddav');
};

// ─── Address books ────────────────────────────────────────────────────────────

export const fetchAddressBooks = async (): Promise<DAVAddressBook[]> => {
    return (await DavSession.open(await activeRef(), 'carddav')).collections;
};

export const davAddressBooks = async (): Promise<DavCollection[]> => {
    const accounts = (await savedDavAccounts()).filter(a => a.verified?.carddav);
    const sessions = await Promise.allSettled(accounts.map(a => DavSession.open(a, 'carddav', a)));
    if (sessions.length && sessions.every(s => s.status === 'rejected')) throw new Error('Could not load address books.');
    return sessions.flatMap(s => s.status === 'fulfilled' ? s.value.collections : []);
};

// ─── Contacts ─────────────────────────────────────────────────────────────────

export const fetchContacts = async (params: { addressBook: DAVAddressBook }): Promise<DAVVCard[]> => {
    const s = await DavSession.open(resourceRef(params.addressBook as DavCollection), 'carddav');
    return s.objects(s.collection(params.addressBook.url));
};

export const createContact = async (params: {
    addressBook: DAVAddressBook;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    company?: string;
    notes?: string;
    title?: string;
    birthday?: string;
    address?: string;
    city?: string;
    country?: string;
    website?: string;
}): Promise<void> => {
    const s = await DavSession.open(resourceRef(params.addressBook as DavCollection), 'carddav');
    await s.write(s.collection(params.addressBook.url), saveVCard(params, crypto.randomUUID()));
};

export const updateContact = async (params: {
    vCard: DAVVCard;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    company?: string;
    notes?: string;
    title?: string;
    birthday?: string;
    address?: string;
    city?: string;
    country?: string;
    website?: string;
}): Promise<void> => {
    const resource = params.vCard as DavResource;
    const s = await DavSession.open(resourceRef(resource), 'carddav'), book = s.collection(resource.collectionUrl);
    const data = await s.original(book, resource);
    await s.write(book, saveVCard(params, parseVCard(data).uid, data), resource);
};

export const deleteContact = async (params: { vCard: DAVVCard }): Promise<void> => {
    const resource = params.vCard as DavResource;
    const s = await DavSession.open(resourceRef(resource), 'carddav');
    await s.write(s.collection(resource.collectionUrl), null, resource);
};

export async function davImportCard(params: DavTarget & { data: string; replace?: DavResource }) {
    const parsed = parseVCard(params.data);
    if (!parsed.displayName && !parsed.email) throw new Error('The imported contact has no name or email.');
    const s = await DavSession.open(params.account, 'carddav'), book = s.collection(params.collectionUrl);
    if (params.replace) {
        const old = parseVCard(await s.original(book, params.replace));
        if (contactDuplicate(parsed, [old]) < 0) throw new Error('The selected contact does not match the import.');
        return s.write(book, withContactUid(params.data, old.uid || parsed.uid || crypto.randomUUID()), params.replace);
    }
    if (contactDuplicate(parsed, (await s.objects(book)).map(r => parseVCard(r.data))) >= 0) throw new Error('Duplicate contact. Refresh the import preview.');
    return s.write(book, parsed.uid ? params.data : withContactUid(params.data, crypto.randomUUID()));
}

// ─── vCard helpers ────────────────────────────────────────────────────────────

function buildVCard(params: {
    uid: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company: string;
    notes: string;
    title: string;
    birthday: string;
    address: string;
    city: string;
    country: string;
    website: string;
}): string {
    const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `UID:${params.uid}`,
        `FN:${params.firstName} ${params.lastName}`.trim(),
        `N:${params.lastName};${params.firstName};;;`,
    ];
    if (params.email)   lines.push(`EMAIL;TYPE=INTERNET:${params.email}`);
    if (params.phone)   lines.push(`TEL;TYPE=CELL:${params.phone}`);
    if (params.company) lines.push(`ORG:${params.company}`);
    if (params.title)   lines.push(`TITLE:${params.title}`);
    if (params.notes)   lines.push(`NOTE:${params.notes}`);
    if (params.birthday) {
        // Store as YYYY-MM-DD
        lines.push(`BDAY:${params.birthday}`);
    }
    if (params.address || params.city || params.country) {
        // ADR format: ;;street;city;state;zip;country
        lines.push(`ADR;TYPE=HOME:;;${params.address};${params.city};;;${params.country}`);
    }
    if (params.website) lines.push(`URL:${params.website}`);
    lines.push('END:VCARD');
    return lines.join('\r\n');
}

function extractUID(vcard: string): string {
    const match = vcard.match(/^UID:(.+)$/m);
    return match ? match[1].trim() : '';
}

function generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}
