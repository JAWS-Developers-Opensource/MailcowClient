import { expect, it, vi } from 'vitest';
import { credentialKey, migrate, type Vault } from '../src/electron/core/auth-store';
import { keyFor } from '../src/electron/core/auth-net';

it('migrates the same mailbox at two servers separately and deletes legacy values only after a durable index', async () => {
    const email = 'alex@example.test', host = 'one.example.test', other = { email, host: 'two.example.test' };
    const memory = new Map(Object.entries({
        host, email, password: 'fixture-one', oauth2_accessToken: 'profile-only', accounts: JSON.stringify([{ ...other, password: 'fixture-two' }]),
    }));
    const vault: Vault = { get: async k => memory.get(k) ?? null, put: async (k,v) => { memory.set(k,v); }, drop: async k => { memory.delete(k); } };
    await expect(migrate(vault, null, async () => { throw new Error('disk full'); })).rejects.toThrow('disk full');
    expect(memory.has('password')).toBe(true);
    const save = vi.fn(async () => undefined);
    const dir = await migrate(vault, null, save);
    expect(dir.selected).toBe(keyFor({ email, host }));
    expect(dir.accounts).toHaveLength(2);
    expect(JSON.stringify(dir)).not.toMatch(/fixture-one|fixture-two|profile-only/);
    expect(memory.has('password')).toBe(false);
    expect(memory.has('oauth2_accessToken')).toBe(false);
    expect(JSON.parse(memory.get(credentialKey(keyFor(other)))!)).toEqual({ kind: 'password', password: 'fixture-two' });
});
