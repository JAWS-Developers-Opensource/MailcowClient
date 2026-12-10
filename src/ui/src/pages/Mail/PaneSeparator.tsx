import { useRef, useState } from 'react';

export function usePaneWidth(key:string, initial:number, min:number, max:number) {
    const [width,setWidth] = useState(() => {
        const n = Number(localStorage.getItem(key));
        return n && Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : initial;
    });
    const change = (n:number) => {
        const value = Math.max(min,Math.min(max,Math.round(n)));
        setWidth(value); localStorage.setItem(key,String(value));
    };
    return {width,change,min,max};
}

export default function PaneSeparator({ label,controls,width,min,max,change }: {label:string;controls:string;width:number;min:number;max:number;change:(n:number)=>void}) {
    const drag = useRef<{start:number;width:number}|null>(null);
    return <div role="separator" aria-label={label} aria-controls={controls} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} tabIndex={0} className="mail-separator"
        onPointerDown={e => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current={start:e.clientX,width}; }}
        onPointerMove={e => { if (drag.current) change(drag.current.width+e.clientX-drag.current.start); }}
        onLostPointerCapture={() => { drag.current=null; }}
        onKeyDown={e => {
            const value=({ArrowLeft:width-12,ArrowRight:width+12,Home:min,End:max} as Record<string,number>)[e.key];
            if (value !== undefined) {e.preventDefault(); change(value);}
        }}/>;
}
