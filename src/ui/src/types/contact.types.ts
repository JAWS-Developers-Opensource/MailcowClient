export type Contact = {
    uid: string;
    displayName: string;
    firstName: string;
    lastName: string;
    email: string;
    emails?: string[];
    phone: string;
    company: string;
    notes: string;
    title?: string;
    birthday?: string;
    address?: string;
    city?: string;
    country?: string;
    website?: string;
    url?: string;
    etag?: string;
    rawVCard?: string;
};

export { parseVCard } from '../../../electron/core/vcard';
