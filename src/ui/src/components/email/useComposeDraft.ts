import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComposeMessage } from '../../../../electron/core/mail';
import type { MailAccount } from '../../types/mail.types';

/** Serialize saves so a delayed write can't resurrect a sent or discarded draft. */
export function useComposeDraft(account: MailAccount, initialId: string | undefined, fields: ComposeMessage, dirty: boolean) {
    const [status, setStatus] = useState(initialId ? 'compose.saved' : '');
    const id = useRef(initialId);
    const queue = useRef<Promise<boolean>>(Promise.resolve(true));
    const saved = useRef('');
    const stopped = useRef(false);
    const mounted = useRef(true);
    const latest = useRef({fields, dirty});
    latest.current = {fields, dirty};
    const {email, host} = account;
    const save = useCallback((sync = false) => {
        const snapshot = latest.current;
        if (stopped.current || !snapshot.dirty && !id.current) return Promise.resolve(true);
        const key = JSON.stringify(snapshot.fields);
        queue.current = queue.current.then(async () => {
            if (stopped.current || key === saved.current && !sync) return true;
            if (mounted.current) setStatus('compose.saving');
            try {
                const result = await window.electron.mail.draftSave({ ...snapshot.fields, account:{email,host}, id:id.current, sync });
                if (!result.success || !result.draft) throw new Error();
                id.current = result.draft.id;
                saved.current = key;
                if (mounted.current) setStatus(result.draft.syncState === 'error' ? 'compose.syncError' : 'compose.saved');
                return true;
            } catch {
                if (mounted.current) setStatus('compose.saveError');
                return false;
            }
        });
        return queue.current;
    }, [email,host]);
    useEffect(() => {
        if (!dirty) return;
        const timer = window.setTimeout(() => { void save(); }, 750);
        return () => window.clearTimeout(timer);
    }, [dirty,fields,save]);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; if (latest.current.dirty && !stopped.current) void save(); };
    }, [save]);
    const remove = async () => {
        stopped.current = true;
        await queue.current;
        try {
            if (id.current && !(await window.electron.mail.draftDelete({account:{email,host}, id:id.current})).success) throw new Error();
            return true;
        } catch { return false; }
    };
    return { status, save, remove, resume:() => { stopped.current = false; } };
}
