import { changeEventData, createEventData, expandCalendar, importEventData } from '../electron/core/calendar'
import type { DavBridge, DavCollection, DavResource } from '../electron/core/davTypes'
import { parseVCard, saveVCard } from '../electron/core/vcard'
import { demoAccount } from './account'
import { checkConnection } from './scenario'

const address = { accountEmail: demoAccount.email, accountHost: demoAccount.host }
function collection(path: string, displayName: string): DavCollection {
    return {
        ...address, url: `https://demo.invalid/${path}/`, displayName, calendarColor: '#315f91',
        canCreate: true, canEdit: true, canDelete: true, scheduling: false,
    }
}
type CollectionMethods = Pick<Window['electron'], 'calGetAllAccountCalendars' | 'calCreateCalendarForAccount' |
    'cardFetchContacts' | 'cardCreateContact' | 'cardUpdateContact' | 'cardDeleteContact'>

export function createDav() {
    const calendars = [collection('calendar', 'Community calendar')]
    const book = collection('contacts', 'Studio contacts')
    const events = new Map<string, DavResource>()
    const cards = new Map<string, DavResource>()
    let revision = 0
    const put = (store: Map<string, DavResource>, collectionUrl: string, filename: string, data: string) => {
        const url = collectionUrl + filename
        store.set(url, { ...address, url, collectionUrl, data, etag: `"demo-${++revision}"` })
    }
    const find = (store: Map<string, DavResource>, ref: { url: string; etag?: string }) => {
        const entry = store.get(ref.url)
        if (!entry || entry.etag !== ref.etag) throw new Error('Demo item changed. Reload and retry.')
        return entry
    }
    const today = new Date()
    today.setHours(11, 0, 0, 0)
    const start = today.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
    const end = new Date(+today + 3600000).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
    put(events, calendars[0].url, 'walk.ics', [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fictional demo//EN', 'BEGIN:VEVENT', 'UID:walk@demo.invalid',
        `DTSTAMP:${start}`, `DTSTART:${start}`, `DTEND:${end}`, 'SUMMARY:Community walk',
        'LOCATION:Imaginary library', 'DESCRIPTION:A fictional event from the sample calendar.', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n'))
    for (const [firstName, lastName, email] of [['Riley', 'Chen', 'riley@demo.invalid'], ['Sam', 'Rivera', 'sam@demo.invalid']]) {
        put(cards, book.url, `${firstName}.vcf`, saveVCard({ firstName, lastName, email, company: 'Fictional Studio' }, firstName))
    }
    const groups = async () => {
        checkConnection()
        return [{ ...address, accountLabel: demoAccount.label, calendars: structuredClone(calendars) }]
    }
    const createCalendar = async ({ displayName, color }: { displayName: string; color?: string }) => {
        checkConnection()
        calendars.push({ ...collection(`calendar-${calendars.length + 1}`, displayName), calendarColor: color ?? '#315f91' })
    }
    const api: DavBridge & CollectionMethods = {
        davCalendars: groups, davCreateCalendar: createCalendar,
        calGetAllAccountCalendars: groups, calCreateCalendarForAccount: createCalendar,
        async davCalendarRange(params) {
            checkConnection()
            return [...events.values()].filter(item => item.collectionUrl === params.collectionUrl).map(resource => ({
                resource: { ...resource }, occurrences: expandCalendar(resource.data, demoAccount, params.collectionUrl, params),
            }))
        },
        async davEventAction(action) {
            checkConnection()
            if (!calendars.some(item => item.url === action.collectionUrl)) throw new Error('Unknown demo calendar.')
            if (action.kind === 'create' || action.kind === 'import') {
                const uid = `event-${revision + 1}`
                const data = action.kind === 'create' ? createEventData(action.draft, uid, demoAccount.email) :
                    importEventData(action.data, demoAccount.email).data
                put(events, action.collectionUrl, `${uid}.ics`, data)
            } else {
                const resource = find(events, action.resource)
                const data = changeEventData(resource.data, action.uid, demoAccount.email, action)
                if (data === null) events.delete(resource.url)
                else put(events, resource.collectionUrl, resource.url.slice(resource.collectionUrl.length), data)
            }
        },
        async davAddressBooks() { checkConnection(); return [{ ...book }] },
        async cardFetchContacts(addressBook) {
            checkConnection()
            return [...cards.values()].filter(item => item.collectionUrl === addressBook.url).map(item => ({ ...item }))
        },
        async cardCreateContact({ addressBook, ...data }) {
            checkConnection()
            if (addressBook.url !== book.url) throw new Error('Unknown demo address book.')
            const uid = `card-${revision + 1}`
            put(cards, book.url, `${uid}.vcf`, saveVCard(data, uid))
        },
        async cardUpdateContact({ vCard, ...data }) {
            checkConnection()
            const old = find(cards, vCard)
            put(cards, book.url, old.url.slice(book.url.length), saveVCard(data, parseVCard(old.data).uid, old.data))
        },
        async cardDeleteContact(vCard) { checkConnection(); cards.delete(find(cards, vCard).url) },
        async davImportCard({ collectionUrl, data, replace }) {
            checkConnection()
            if (collectionUrl !== book.url) throw new Error('Unknown demo address book.')
            const file = replace ? find(cards, replace).url.slice(book.url.length) : `card-${revision + 1}.vcf`
            put(cards, book.url, file, data)
        },
    }
    return api
}
