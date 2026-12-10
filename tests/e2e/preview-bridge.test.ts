import { afterEach, expect, it } from 'vitest'
import { createDemoBridge } from '../../src/preview/bridge'
import { selectScenario } from '../../src/preview/scenario'

afterEach(() => selectScenario('online', () => {}))

it('retains failed sends as editable drafts; a new session cannot see prior sends', async () => {
    const { mail } = createDemoBridge()
    const letter = { subject: 'Demo rehearsal', to: 'riley@demo.invalid', body: 'Only in this test.' }
    selectScenario('offline', () => {})
    expect(await mail.send(letter)).toMatchObject({ success: false, delivery: 'failed' })
    const { draft } = await mail.draftSave({ ...letter, sync: true })
    expect(draft?.syncState).toBe('error')
    selectScenario('online', () => {})
    expect((await mail.draftList()).drafts).toContainEqual(draft)
    expect((await mail.list({ folder: 'Sent' })).emails).toEqual([])
    expect((await mail.send(letter)).delivery).toBe('sent')
    expect((await mail.list({ folder: 'Sent' })).emails[0].subject).toBe(letter.subject)
    expect((await createDemoBridge().mail.list({ folder: 'Sent' })).emails).toEqual([])
})

it('never accepts credentials, opens web login or dispatches native notifications', async () => {
    const { auth, desktop } = createDemoBridge()
    await expect(auth.password({ ticket: 'fixture', password: 'fixture', trustHosts: [] })).rejects.toThrow('unavailable')
    await expect(auth.openWeb({ ticket: 'fixture' })).rejects.toThrow('unavailable')
    await expect(desktop.testNotification()).rejects.toThrow('unavailable')
    expect(await auth.restore()).toMatchObject({ email: 'alex@demo.invalid' })
})

it('applies a one-shot failure without changing the saved contact', async () => {
    const demo = createDemoBridge()
    const [book] = await demo.davAddressBooks()
    const [card] = await demo.cardFetchContacts(book)
    selectScenario('error', () => {})
    await expect(demo.cardDeleteContact(card)).rejects.toThrow('Simulated demo error')
    expect(await demo.cardFetchContacts(book)).toContainEqual(card)
    await demo.cardDeleteContact(card)
    expect(await demo.cardFetchContacts(book)).not.toContainEqual(card)
})

it('returns the edited event only for its visible range and refuses stale calendar actions', async () => {
    const demo = createDemoBridge()
    const [group] = await demo.davCalendars()
    const target = { account: { email: group.accountEmail, host: group.accountHost }, collectionUrl: group.calendars[0].url }
    const draft = { title: 'Preview meeting', startDate: '2027-01-15T10:00:00Z', endDate: '2027-01-15T11:00:00Z' }
    const range = { ...target, startMs: Date.parse('2027-01-15T00:00Z'), endMs: Date.parse('2027-01-16T00:00Z') }
    await demo.davEventAction({ ...target, kind: 'create', draft })
    const row = (await demo.davCalendarRange(range)).find(row => row.occurrences.some(event => event.title === draft.title))
    if (!row) throw new Error('Missing created event')
    const uid = row.occurrences[0].uid
    await demo.davEventAction({ ...target, resource: row.resource, uid, kind: 'edit', draft: { ...draft, title: 'Edited meeting' } })
    await expect(demo.davEventAction({ ...target, resource: row.resource, uid, kind: 'remove' })).rejects.toThrow('changed')
    expect((await demo.davCalendarRange(range)).flatMap(row => row.occurrences.map(event => event.title))).toContain('Edited meeting')
})
