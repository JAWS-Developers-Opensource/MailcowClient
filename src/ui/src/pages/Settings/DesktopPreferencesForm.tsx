import { useEffect, useState } from 'react';
import type { DesktopPreferences } from '../../../../electron/core/desktop';
import { useSettingsCopy } from './settingsCopy';

type Toggle = 'calendar' | 'newMail' | 'syncErrors' | 'preview' | 'paused';
const toggles: Toggle[] = ['newMail', 'calendar', 'syncErrors', 'preview', 'paused'];

export default function DesktopPreferencesForm() {
    const s = useSettingsCopy();
    const [base, setBase] = useState<DesktopPreferences>();
    const [draft, setDraft] = useState<DesktopPreferences>();
    const [busy, setBusy] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState('');
    useEffect(() => {
        let current = true;
        setBusy(true);
        setError(null);
        window.electron.desktop.getPreferences().then(result => {
            if (current) { setBase(result); setDraft(result); }
        }).catch(reason => {
            if (current) setError(reason instanceof Error ? reason.message : '');
        }).finally(() => { if (current) setBusy(false); });
        return () => { current = false; };
    }, [attempt]);
    function edit<K extends keyof DesktopPreferences>(key: K, value: DesktopPreferences[K]) {
        if (draft) { setDraft({ ...draft, [key]: value }); setNotice(''); }
    }
    async function run(test: boolean) {
        if (!base || !draft || busy) return;
        setBusy(true);
        setError(null);
        setNotice('');
        try {
            if (test) {
                await window.electron.desktop.testNotification();
                setNotice(s('tested'));
            } else {
                const patch = Object.fromEntries(Object.entries(draft).filter(([key, value]) => base[key as keyof DesktopPreferences] !== value));
                const saved = await window.electron.desktop.updatePreferences(patch);
                setBase(saved); setDraft(saved); setNotice(s('savedPrefs'));
            }
        } catch (reason) { setError(reason instanceof Error ? reason.message : s('saveError')); }
        finally { setBusy(false); }
    }
    return <section className="settings-section" aria-labelledby="prefs-heading">
        <h2 id="prefs-heading">{s('prefs')}</h2>
        {draft && <form onSubmit={event => { event.preventDefault(); void run(false); }}>
            <fieldset disabled={busy} className="settings-fields"><legend className="mc-sr">{s('prefs')}</legend>
                <label className="settings-field">{s('signature')}
                    <textarea maxLength={10000} rows={3} value={draft.signature} onChange={event => edit('signature', event.target.value)}
                        placeholder={s('signOff')} />
                </label>
                <h3>{s('notifications')}</h3>
                {toggles.map(key => <label key={key} className="settings-toggle">
                    <input type="checkbox" checked={draft[key]} onChange={event => edit(key, event.target.checked)} />{s(key)}
                </label>)}
                <label className="settings-field">{s('lead')}
                    <input type="number" min={0} max={10080} step={1} required value={Number.isNaN(draft.leadMinutes) ? '' : draft.leadMinutes}
                        onChange={event => edit('leadMinutes', event.target.valueAsNumber)} />
                </label>
                <p>{s('alertHint')}</p>
                <div className="settings-actions">
                    <button className="mc-btn mc-primary" type="submit" disabled={JSON.stringify(draft) === JSON.stringify(base)}>{s('savePrefs')}</button>
                    <button className="mc-btn" type="button" onClick={() => void run(true)}>{s('test')}</button>
                </div>
            </fieldset>
        </form>}
        {!draft && error === null && <p role="status">{s('loadingPrefs')}</p>}
        {notice && <p role="status">{notice}</p>}
        {error !== null && <p className="mc-error" role="alert">{error || s('prefsError')}</p>}
        {!draft && error !== null && <button className="mc-btn" onClick={() => setAttempt(value => value + 1)}>{s('retryPrefs')}</button>}
    </section>;
}
