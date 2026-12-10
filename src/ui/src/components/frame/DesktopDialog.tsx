import { useEffect, useRef, type ReactNode } from 'react';

/** A native modal supplies focus containment, inert background and focus restoration. */
export default function DesktopDialog({ label, onCancel, children, className = '' }: {
    label:string; onCancel:()=>void; children:ReactNode; className?:string;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const el = ref.current!;
        if (typeof el.showModal === 'function') el.showModal();
        else el.setAttribute('open', '');
        return () => { if (el.open) el.close?.(); };
    }, []);
    return <dialog ref={ref} aria-label={label} aria-modal="true" className={`mc-dialog ${className}`} onCancel={event => { event.preventDefault(); onCancel(); }}>{children}</dialog>;
}
