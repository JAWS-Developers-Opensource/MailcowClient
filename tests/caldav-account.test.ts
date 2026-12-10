import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ accounts: vi.fn(), client: vi.fn() }));
vi.mock('tsdav', () => ({ DAVClient: mocks.client }));
vi.mock('../src/electron/storage', () => ({ getAccountsWithCredentials: mocks.accounts, getCredentials: vi.fn() }));

import { createCalendarForAccount, createEventForAccount, queryCalendarForAccount } from '../src/electron/caldav';

beforeEach(() => {
    mocks.accounts.mockReset().mockResolvedValue([{ email: 'alex@example.test', host: 'mail.example.test', password: 'secret' }]);
    mocks.client.mockReset();
});

it('rejects unknown account requests instead of using another account', async () => {
    const account = { accountEmail: 'other@example.test', accountHost: 'mail.example.test' };
    await expect(createCalendarForAccount({ ...account, displayName: 'Test' })).rejects.toThrow('No credentials found');
    await expect(queryCalendarForAccount({ ...account, calendar: { url: 'https://mail.example.test/calendar/' }, month: 0, year: 2027 })).rejects.toThrow('No credentials found');
    await expect(createEventForAccount({ ...account, calendar: { url: 'https://mail.example.test/calendar/' }, title: 'Test', startDate: '2027-01-01', endDate: '2027-01-02' })).rejects.toThrow('No credentials found');
    expect(mocks.client).not.toHaveBeenCalled();
});
