import { useCallback, useEffect, useRef, useState } from 'react';
import type { MailAccount, MailFolder, MailMessage, MailBody, MailSearch } from '../../types/mail.types';
import { formattedHtml, textHtml } from '../../components/email/messagePresentation';

interface Selection { uid:number; folder:string; uidValidity?:string }

export function useMailbox(account:MailAccount) {
    const {email,host} = account;
    const [folders,setFolders] = useState<MailFolder[]>([]);
    const [folder,setFolder] = useState('INBOX');
    const [search,setSearch] = useState<MailSearch>({});
    const [messages,setMessages] = useState<MailMessage[]>([]);
    const [next,setNext] = useState<number>();
    const validity = useRef<string>();
    const [folderErr,setFolderErr] = useState(false);
    const [listErr,setListErr] = useState(false);
    const [bodyErr,setBodyErr] = useState(false);
    const [actionErr,setActionErr] = useState(false);
    const [busy,setBusy] = useState(false);
    const loading = useRef(false);
    const [selection,setSelection] = useState<Selection>();
    const [body,setBody] = useState<MailBody>();
    const [revision,setRevision] = useState(0);
    const gen = useRef(0);
    const readGen = useRef(0);
    const clear = useCallback(() => { ++readGen.current; setBody(undefined); setSelection(undefined); setBodyErr(false); },[]);
    const refresh = useCallback(() => { setRevision(n => n+1); },[]);
    useEffect(() => {
        let current = true;
        if (!email || !host) return;
        setFolderErr(false);
        window.electron.mail.folders({account:{email,host}}).then(r => {
            if (!r.success) throw new Error();
            if (current) setFolders(r.details);
        }).catch(() => { if (current) setFolderErr(true); });
        return () => { current = false; };
    }, [email,host,revision]);
    const load = useCallback(async (beforeUid?:number) => {
        if (!email || !host || beforeUid !== undefined && loading.current) return;
        const request = ++gen.current;
        loading.current = true; setBusy(true); setListErr(false);
        try {
            const r = await window.electron.mail.list({account:{email,host},folder,limit:40, beforeUid,
                uidValidity:beforeUid === undefined ? undefined : validity.current, search:Object.keys(search).length ? search : undefined});
            if (request !== gen.current) return;
            if (!r.success) throw new Error();
            if (beforeUid !== undefined && r.uidValidity !== validity.current) { clear(); refresh(); return; }
            validity.current=r.uidValidity;
            setMessages(prev => beforeUid === undefined ? r.emails : [...new Map([...prev,...r.emails].map(m => [m.uid,m])).values()]);
            setNext(r.hasMore ? r.nextBeforeUid : undefined);
        } catch { if (request === gen.current) setListErr(true); }
        finally { if (request === gen.current) { loading.current=false; setBusy(false); } }
    },[email,host,folder,search,clear,refresh]);
    useEffect(() => {
        const listGeneration = gen;
        const bodyGeneration = readGen;
        clear(); setMessages([]); setNext(undefined); validity.current=undefined; setActionErr(false);
        void load();
        return () => { ++listGeneration.current; ++bodyGeneration.current; };
    },[load,revision,clear]);
    const read = useCallback(async (target:Selection) => {
        const request=++readGen.current;
        setSelection(target); setBody(undefined); setBodyErr(false);
        try {
            const r=await window.electron.mail.body({ account:{email,host},...target });
            if (request !== readGen.current) return;
            if (!r.success) throw new Error();
            setBody({...r, bodyHtml:r.bodyHtml ? formattedHtml(r.bodyHtml) : r.bodyText ? `<pre>${textHtml(r.bodyText)}</pre>` : undefined});
            setMessages(prev => prev.map(m => m.uid === target.uid && m.folder === target.folder && !m.flags.includes('\\Seen') ? {...m,flags:[...m.flags,'\\Seen']} : m));
        } catch { if (request === readGen.current) setBodyErr(true); }
    },[email,host]);
    const choose = (value:string) => {
        ++gen.current; clear(); setFolder(value); setSearch({}); setMessages([]); setNext(undefined);
    };
    async function mutate(uid:number, action:'seen'|'flagged'|'move'|'trash', option?:string|boolean) {
        const request=gen.current;
        setActionErr(false);
        const args={account:{email,host},folder,uids:[uid],uidValidity:validity.current || selection?.uidValidity};
        const m=window.electron.mail;
        try {
            const r=action === 'trash' ? await m.trash({...args,permanent:option === true,confirmed:option === true}) :
                action === 'move' ? await m.move({...args,toFolder:String(option)}) : await m.setFlag({...args,flag:action,value:option === true});
            if (request !== gen.current) return;
            if (!r.success) throw new Error();
            if (action === 'trash' || action === 'move') {
                setMessages(prev => prev.filter(m => m.uid !== uid));
                if (selection?.uid === uid) clear();
            } else {
                const flag=action === 'seen' ? '\\Seen' : '\\Flagged';
                setMessages(prev => prev.map(m => m.uid !== uid ? m : {...m,flags:[...m.flags.filter(f => f !== flag),...(option ? [flag] : [])]}));
            }
        } catch { if (request === gen.current) setActionErr(true); }
    }
    return {folders,folder,choose,search,setSearch,messages,next,load,busy,selection,read,body,clear,mutate,refresh,folderErr,listErr,bodyErr,actionErr,validity};
}
