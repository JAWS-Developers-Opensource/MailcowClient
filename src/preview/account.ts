import type { AccountPublic } from '../electron/core/auth-contract'

export const demoAccount: AccountPublic = {
    id: 'demo-account',
    email: 'alex@demo.invalid',
    host: 'demo.invalid',
    label: 'Alex Morgan',
    method: 'password',
    verified: { imap: true, smtp: true, caldav: true, carddav: true, sieve: true },
}
