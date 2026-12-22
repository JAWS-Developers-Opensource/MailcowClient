/** Only plain web links leave the app: no custom protocols, files or embedded credentials. */
export function externalUrl(value: string): string | undefined {
    if (typeof value !== 'string' || value.length > 8192) return;
    let url: URL;
    try { url = new URL(value); } catch { return; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
    return url.href;
}
