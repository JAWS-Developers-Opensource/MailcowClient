import { useState } from 'react';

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
