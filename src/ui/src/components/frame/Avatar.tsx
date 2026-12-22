import type { CSSProperties } from 'react';
import { initials, senderName } from '../email/messagePresentation';

const hues = [150, 85, 45, 20, 230, 195, 320];

/** Decorative: the person's name must always be shown as text beside it. */
export default function Avatar({ name, size }: { name: string; size?: number }) {
    const label = senderName(name);
    let hash = 0;
    for (const ch of label) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const style = { '--t': hues[hash % hues.length], ...(size ? { width: size, height: size, fontSize: size * .37 } : {}) } as CSSProperties;
    return <span className="mc-avatar" style={style} aria-hidden="true">{initials(label)}</span>;
}
