import { Duplex } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { negotiateSieve } from '../src/electron/sieveProtocol';
import { SieveWire, type SieveRows } from '../src/electron/sieveWire';

const creds = { email: 'alex@example.test', host: 'mail.example.test', password: 'fixture' };
const rows = (...pairs: string[][]): SieveRows => pairs.map(pair => pair.map(value => ({ value, quoted: true })));
function mockWire(greeting: SieveRows) {
    return { response: vi.fn(async () => greeting), command: vi.fn<SieveWire['command']>(async () => []) };
}
function stream() {
    return new Duplex({ read() {}, write(_data, _encoding, done) { done(); } });
}

describe('bounded ManageSieve transport', () => {
    it('never sends credentials without STARTTLS, certificate verification, and post-TLS SASL support', async () => {
        const plain = mockWire(rows(['SASL', 'PLAIN']));
        const upgrade = vi.fn(async () => { throw new Error('Certificate mismatch'); });
        await expect(negotiateSieve(plain, upgrade, creds)).rejects.toThrow('No credentials');
        expect(plain.command).not.toHaveBeenCalled();
        expect(upgrade).not.toHaveBeenCalled();
        plain.response.mockResolvedValue(rows(['STARTTLS'], ['SASL', 'PLAIN']));
        await expect(negotiateSieve(plain, upgrade, creds)).rejects.toThrow('Certificate mismatch');
        const secure = mockWire(rows(['SASL', 'EXTERNAL']));
        await expect(negotiateSieve(plain, async () => secure, creds)).rejects.toThrow('does not offer mailbox password');
        expect(secure.command).not.toHaveBeenCalled();
        expect(plain.command.mock.calls.map(([cmd]) => cmd)).toEqual(['STARTTLS', 'STARTTLS']);
    });

    it('uses only authenticated extension values, and encodes command literal sizes in UTF-8 bytes', async () => {
        const plain = mockWire(rows(['STARTTLS'], ['SIEVE', 'vacation']));
        const secure = mockWire(rows(['SASL', 'PLAIN'], ['SIEVE', 'vacation']));
        secure.command.mockResolvedValueOnce([]).mockResolvedValueOnce(rows(['VERSION', '1.0'], ['SIEVE', 'fileinto']));
        const session = await negotiateSieve(plain, async () => secure, creds);
        expect(session.extensions).toEqual(['fileinto']);
        expect(session.canCheck).toBe(true);
        expect(secure.command.mock.calls[0][0]).toBe(`AUTHENTICATE "PLAIN" "${Buffer.from('\0' + creds.email + '\0fixture').toString('base64')}"`);
        await session.check('é\r\n');
        expect(secure.command.mock.calls[2][0]).toBe('CHECKSCRIPT {4+}\r\né\r\n');
        secure.command.mockResolvedValueOnce([[{ quoted: true, value: 'SOGo' }, { quoted: false, value: 'ACTIVE' }]]);
        expect(await session.list()).toEqual({ names: ['SOGo'], active: 'SOGo' });
        await expect(session.get('bad\r\nname')).rejects.toThrow('script name');
    });

    it('handles fragmented delimiters, escaped names, literal records and exact script line endings', async () => {
        const socket = stream(), wire = new SieveWire(socket);
        const pending = wire.response('read');
        const script = 'Café\r\nOK\r\n';
        const buffer = Buffer.from(`"A\\"B" ACTIVE\r\n{${Buffer.byteLength(script)}}\r\n${script}\r\nOK "done"\r\n`);
        for (const byte of buffer) {
            socket.push(Buffer.of(byte));
            await new Promise(resolve => setImmediate(resolve));
        }
        expect(await pending).toEqual([[{ value: 'A"B', quoted: true }, { value: 'ACTIVE', quoted: false }], [{ value: script, quoted: true }]]);
        socket.destroy();
    });

    it('rejects oversized literals before reading their body and ignores secret-bearing server diagnostics', async () => {
        const socket = stream(), wire = new SieveWire(socket);
        socket.push('{999999999999}\r\n');
        await expect(wire.response('read')).rejects.toThrow('256 KiB');
        socket.destroy();
        const errorSocket = stream(), errorWire = new SieveWire(errorSocket);
        errorSocket.push('NO "do-not-echo-this"\r\n');
        await expect(errorWire.response('mailbox sign-in')).rejects.toThrow(/^ManageSieve rejected mailbox sign-in\.$/);
        errorSocket.destroy();
    });

    it('closes on unexpected plaintext after STARTTLS and on truncated responses', async () => {
        const socket = stream(), wire = new SieveWire(socket);
        socket.push('OK\r\nunexpected\r\n');
        await wire.response('STARTTLS');
        expect(() => wire.detachForTls()).toThrow('Unexpected plaintext');
        socket.destroy();
        const shortSocket = stream(), shortWire = new SieveWire(shortSocket);
        shortSocket.push('{10}\r\npartial');
        shortSocket.push(null);
        await expect(shortWire.response('read')).rejects.toThrow('closed');
        shortSocket.destroy();
    });
});
