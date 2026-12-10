import type { Duplex } from 'node:stream';
import { MAX_SCRIPT_BYTES } from './core/sieve.js';

type Token = { value: string; quoted: boolean };
export type SieveRows = Token[][];
const crlf = Buffer.from('\r\n');
const maxLine = 64 * 1024;
const maxBuffered = MAX_SCRIPT_BYTES + maxLine;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** One connection, one command in flight. Limits apply before allocating for any literal. */
export class SieveWire {
    private buffer = Buffer.alloc(maxBuffered);
    private start = 0;
    private end = 0;
    private total = 0;
    private failure?: Error;
    private wake?: () => void;

    constructor(private socket: Duplex) {
        socket.on('data', this.data);
        socket.on('error', this.fail);
        socket.on('end', this.closed);
        socket.on('close', this.closed);
    }

    private fail = (error: Error) => {
        this.failure ??= error;
        this.wake?.();
    };
    private closed = () => this.fail(new Error('ManageSieve closed the connection.'));
    private data = (chunk: Buffer) => {
        this.total += chunk.length;
        if (this.total > 4 * 1024 * 1024 || this.end - this.start + chunk.length > maxBuffered) {
            this.fail(new Error('ManageSieve response exceeds the safe size limit.'));
            this.socket.destroy();
            return;
        }
        if (this.end + chunk.length > this.buffer.length) {
            this.buffer.copy(this.buffer, 0, this.start, this.end);
            this.end -= this.start;
            this.start = 0;
        }
        chunk.copy(this.buffer, this.end);
        this.end += chunk.length;
        this.wake?.();
    };

    detachForTls() {
        if (this.failure) throw this.failure;
        if (this.end !== this.start) throw new Error('Unexpected plaintext after STARTTLS.');
        this.socket.pause();
        this.socket.off('data', this.data);
        this.socket.off('error', this.fail);
        this.socket.off('end', this.closed);
        this.socket.off('close', this.closed);
    }

    private async more() {
        if (this.failure) throw this.failure;
        await new Promise<void>(resolve => { this.wake = resolve; });
        this.wake = undefined;
        if (this.failure && this.end === this.start) throw this.failure;
    }

    private async line(): Promise<string> {
        let scanned = 0;
        for (;;) {
            const available = this.buffer.subarray(this.start, this.end);
            const pos = available.indexOf(crlf, scanned);
            if (pos > maxLine || (pos === -1 && available.length > maxLine + 1)) throw new Error('ManageSieve line is too long.');
            if (pos !== -1) {
                this.start += pos + 2;
                return utf8.decode(available.subarray(0, pos));
            }
            scanned = Math.max(0, available.length - 1);
            await this.more();
        }
    }

    private async literal(length: number): Promise<string> {
        if (!Number.isSafeInteger(length) || length < 0 || length > MAX_SCRIPT_BYTES) {
            throw new Error('ManageSieve script exceeds the 256 KiB safety limit.');
        }
        while (this.end - this.start < length) await this.more();
        const result = utf8.decode(this.buffer.subarray(this.start, this.start + length));
        this.start += length;
        return result;
    }

    private async tokens(first: string): Promise<Token[]> {
        let line = first;
        const record: Token[] = [];
        while (line.length) {
            if (record.length >= 16) throw new Error('Invalid ManageSieve record.');
            if (line[0] === '"') {
                const match = /^"((?:[^"\\\r\n\0]|\\["\\])*)"/.exec(line);
                if (!match) throw new Error('Invalid quoted ManageSieve string.');
                record.push({ value: match[1].replace(/\\(["\\])/g, '$1'), quoted: true });
                line = line.slice(match[0].length);
            } else if (line[0] === '{') {
                const match = /^\{(\d+)\+?\}$/.exec(line);
                if (!match) throw new Error('Invalid ManageSieve literal.');
                record.push({ value: await this.literal(Number(match[1])), quoted: true });
                line = await this.line();
            } else {
                const match = /^[a-zA-Z0-9._/-]+/.exec(line);
                if (!match) throw new Error('Invalid ManageSieve token.');
                record.push({ value: match[0], quoted: false });
                line = line.slice(match[0].length);
            }
            if (line && !line.startsWith(' ')) throw new Error('Invalid ManageSieve token separator.');
            line = line.trimStart();
        }
        return record;
    }

    async response(operation: string): Promise<SieveRows> {
        const rows: SieveRows = [];
        for (;;) {
            const line = await this.line();
            const status = /^(OK|NO|BYE)(?: |$)/i.exec(line);
            if (status) {
                if (status[1].toUpperCase() !== 'OK') {
                    if (/\(QUOTA(?:[)/])/i.test(line)) throw new Error('ManageSieve storage quota exceeded. Free script space in your mailbox.');
                    throw new Error(`ManageSieve rejected ${operation}.`);
                }
                // A status message itself may be a literal (its contents are never logged).
                const size = / \{(\d+)\+?\}$/.exec(line);
                if (size) {
                    await this.literal(Number(size[1]));
                    if (await this.line() !== '') throw new Error('Invalid ManageSieve status terminator.');
                }
                return rows;
            }
            if (rows.length >= 512 || !line) throw new Error('Invalid or oversized ManageSieve response.');
            rows.push(await this.tokens(line));
        }
    }

    async command(command: string, operation: string): Promise<SieveRows> {
        if (this.failure) throw this.failure;
        await new Promise<void>((resolve, reject) => this.socket.write(command + '\r\n', (error?: Error | null) => error ? reject(error) : resolve()));
        return this.response(operation);
    }
}
