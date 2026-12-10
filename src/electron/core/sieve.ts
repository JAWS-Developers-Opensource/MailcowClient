export type SieveRule = {
    field: 'from' | 'to' | 'subject';
    contains: string;
    action: 'keep' | 'fileinto';
    folder: string;
};

export type SieveDocument = {
    rules: SieveRule[];
    vacation: { enabled: boolean; days: number; message: string };
};

export type SieveSnapshot = {
    revision: string;
    activeName: string | null;
    activeSource: string;
    managed: boolean;
    extensions: string[];
    document: SieveDocument;
};

export type SieveUpdate = { revision: string; replaceExternal: boolean; document: SieveDocument };

export interface SieveBridge {
    load(): Promise<SieveSnapshot>;
    apply(request: SieveUpdate): Promise<SieveSnapshot>;
}

export const MAX_RULES = 32;
export const MAX_SCRIPT_BYTES = 256 * 1024;
const marker = '# MailcowClient personal filters v1';

export function emptyDocument(): SieveDocument {
    return { rules: [], vacation: { enabled: false, days: 7, message: '' } };
}

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid filter settings.');
    return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, multiline = false): string {
    if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid ${label} (maximum ${max} characters).`);
    const normalized = multiline ? value.replace(/\r\n/g, '\n') : value;
    for (const char of normalized) {
        const code = char.codePointAt(0)!;
        if ((code < 32 && !(multiline && char === '\n')) || code === 127 || (code >= 0xd800 && code <= 0xdfff)) {
            throw new Error(`Unsupported character in ${label}.`);
        }
    }
    return normalized;
}

export function validateDocument(input: unknown): SieveDocument {
    const raw = record(input);
    if (!Array.isArray(raw.rules) || raw.rules.length > MAX_RULES) throw new Error(`Use at most ${MAX_RULES} rules.`);
    const rules = Array.from(raw.rules, (entry): SieveRule => {
        const { field, action, contains, folder } = record(entry);
        if (field !== 'from' && field !== 'to' && field !== 'subject') throw new Error('Unsupported filter condition.');
        if (action !== 'keep' && action !== 'fileinto') throw new Error('Unsupported filter action.');
        const needle = text(contains, 'match text', 256);
        const mailbox = text(folder, 'folder name', 256);
        if (!needle.trim()) throw new Error('Enter text to match in every rule.');
        if (action === 'fileinto' && !mailbox.trim()) throw new Error('Enter an existing mailbox folder.');
        return { field, contains: needle, action, folder: action === 'fileinto' ? mailbox : '' };
    });
    const { enabled, days, message } = record(raw.vacation);
    if (typeof enabled !== 'boolean' || typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365) {
        throw new Error('Automatic reply interval must be 1–365 whole days.');
    }
    const body = text(message, 'automatic reply', 4096, true);
    if (enabled && !body.trim()) throw new Error('Enter an automatic reply message.');
    return { rules, vacation: { enabled, days, message: body } };
}

export function validateUpdate(input: unknown): SieveUpdate {
    const raw = record(input);
    if (typeof raw.revision !== 'string' || !/^[0-9a-f]{64}$/.test(raw.revision) || typeof raw.replaceExternal !== 'boolean') {
        throw new Error('Load the current filters before applying changes.');
    }
    return { revision: raw.revision, replaceExternal: raw.replaceExternal, document: validateDocument(raw.document) };
}

function quoted(value: string) {
    return `"${value.replace(/["\\]/g, '\\$&')}"`;
}

export function requiredExtensions(doc: SieveDocument): string[] {
    return [
        ...(doc.vacation.enabled ? ['vacation'] : []),
        ...(doc.rules.some(rule => rule.action === 'fileinto') ? ['fileinto'] : []),
    ];
}

export function renderScript(input: SieveDocument): string {
    const doc = validateDocument(input);
    const lines = [marker, `# ${JSON.stringify(doc)}`];
    const requires = requiredExtensions(doc);
    if (requires.length) lines.push(`require [${requires.map(quoted).join(', ')}];`);
    if (doc.vacation.enabled) {
        lines.push(`vacation :days ${doc.vacation.days} text:`, ...doc.vacation.message.split('\n').map(line => line.replace(/^\./, '..')), '.', ';');
    }
    for (const rule of doc.rules) {
        lines.push(`if header :contains ${quoted(rule.field)} ${quoted(rule.contains)} {`,
            rule.action === 'keep' ? '  keep;' : `  fileinto ${quoted(rule.folder)};`, '  stop;', '}');
    }
    return lines.join('\r\n') + '\r\n';
}

/** Only a full round trip is editable. A marker alone does not make an external script ours. */
export function readManagedScript(source: string): SieveDocument | undefined {
    const normalized = source.replace(/\r\n/g, '\n');
    if (!normalized.startsWith(marker + '\n# ')) return;
    try {
        const doc = validateDocument(JSON.parse(normalized.split('\n', 2)[1].slice(2)));
        if (renderScript(doc).replace(/\r\n/g, '\n') === normalized) return doc;
    } catch { /* Treat edited or incompatible versions as external. */ }
}
