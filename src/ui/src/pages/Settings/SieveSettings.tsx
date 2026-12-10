import { useState } from 'react';
import { MAX_RULES, type SieveDocument, type SieveRule, type SieveSnapshot } from '../../../../electron/core/sieve';
import { useSettingsCopy } from './settingsCopy';

export default function SieveSettings() {
    const s = useSettingsCopy();
    const [snapshot, setSnapshot] = useState<SieveSnapshot>();
    const [draft, setDraft] = useState<SieveDocument>();
    const [replace, setReplace] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const external = !!snapshot && snapshot.activeName !== null && !snapshot.managed;
    const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(snapshot?.document);

    async function run(apply: boolean) {
        if (busy) return;
        if (!apply && dirty && !window.confirm(s('reloadConfirm'))) return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const result = apply && snapshot && draft
                ? await window.electron.sieve.apply({ revision: snapshot.revision, replaceExternal: replace, document: draft })
                : await window.electron.sieve.load();
            setSnapshot(result);
            setDraft(result.document);
            setReplace(false);
            setNotice(s(apply ? 'applied' : 'loaded'));
        } catch (reason) { setError(reason instanceof Error ? reason.message : s('sieveError')); }
        finally { setBusy(false); }
    }

    function editRule(index: number, patch: Partial<SieveRule>) {
        if (draft) setDraft({ ...draft, rules: draft.rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule) });
    }
    function moveRule(index: number, step: number) {
        if (!draft) return;
        const rules = draft.rules.slice();
        [rules[index], rules[index + step]] = [rules[index + step], rules[index]];
        setDraft({ ...draft, rules });
    }
    function exportScript() {
        if (!snapshot) return;
        const url = URL.createObjectURL(new Blob([snapshot.activeSource], { type: 'text/plain;charset=utf-8' }));
        const link = document.createElement('a');
        link.download = 'mailbox-filters.sieve';
        link.href = url;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return <section className="settings-section" aria-labelledby="filters-heading">
        <h2 id="filters-heading">{s('filters')}</h2>
        <p>{s('filtersHint')}</p>
        <button className="mc-btn" type="button" disabled={busy} onClick={() => void run(false)}>{s(snapshot ? 'reload' : 'load')}</button>
        {busy && <p role="status">{s('contacting')}</p>}
        {snapshot && draft && <fieldset className="settings-fields" disabled={busy}>
            <legend className="mc-sr">{s('serverRules')}</legend>
            <dl className="settings-facts">
                <dt>{s('active')}</dt><dd>{snapshot.activeName ?? s('none')}</dd>
                <dt>{s('fileinto')}</dt><dd>{s(snapshot.extensions.includes('fileinto') ? 'supported' : 'unavailable')}</dd>
                <dt>{s('vacation')}</dt><dd>{s(snapshot.extensions.includes('vacation') ? 'supported' : 'unavailable')}</dd>
            </dl>
            {snapshot.activeName !== null && <details className="settings-script" open={external || undefined}>
                <summary>{s('backup')}</summary>
                {external && <p>{s('external')}</p>}
                <label className="settings-field">{s('source')}
                    <textarea readOnly value={snapshot.activeSource} spellCheck={false} rows={4} />
                </label>
                <button type="button" className="mc-btn" onClick={exportScript}>{s('export')}</button>
            </details>}
            <h3>{s('incoming')}</h3>
            <p>{s('order')}</p>
            {!draft.rules.length && <p>{s('empty')}</p>}
            {draft.rules.map((rule, index) => <fieldset className="settings-rule" key={index}>
                <legend>{s('rule', index + 1)}</legend>
                <div className="settings-grid">
                    <label className="settings-field">{s('header')}
                        <select value={rule.field} onChange={event => editRule(index, { field: event.target.value as SieveRule['field'] })}>
                            <option value="subject">{s('subject')}</option><option value="from">{s('from')}</option><option value="to">{s('to')}</option>
                        </select>
                    </label>
                    <label className="settings-field">{s('contains')}
                        <input value={rule.contains} maxLength={256} onChange={event => editRule(index, { contains: event.target.value })} />
                    </label>
                    <label className="settings-field">{s('then')}
                        <select value={rule.action} onChange={event => editRule(index, { action: event.target.value as SieveRule['action'] })}>
                            <option value="keep">{s('keep')}</option>
                            <option disabled={!snapshot.extensions.includes('fileinto')} value="fileinto">{s('fileinto')}</option>
                        </select>
                    </label>
                    {rule.action === 'fileinto' && <label className="settings-field">{s('folder')}
                        <input value={rule.folder} maxLength={256} onChange={event => editRule(index, { folder: event.target.value })} />
                    </label>}
                </div>
                <div className="settings-actions">
                    <button className="mc-btn" disabled={index === 0} onClick={() => moveRule(index, -1)} aria-label={`${s('up')}: ${s('rule', index + 1)}`}>{s('up')}</button>
                    <button className="mc-btn" disabled={index === draft.rules.length - 1} onClick={() => moveRule(index, 1)} aria-label={`${s('down')}: ${s('rule', index + 1)}`}>{s('down')}</button>
                    <button className="mc-btn" onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, i) => i !== index) })} aria-label={`${s('remove')}: ${s('rule', index + 1)}`}>{s('remove')}</button>
                </div>
            </fieldset>)}
            <button type="button" className="mc-btn" disabled={draft.rules.length >= MAX_RULES} onClick={() =>
                setDraft({ ...draft, rules: [...draft.rules, { field: 'subject', contains: '', action: 'keep', folder: '' }] })}>{s('add')}</button>
            <h3>{s('away')}</h3>
            <label className="settings-toggle">
                <input type="checkbox" checked={draft.vacation.enabled} disabled={!snapshot.extensions.includes('vacation') && !draft.vacation.enabled}
                    onChange={event => setDraft({ ...draft, vacation: { ...draft.vacation, enabled: event.target.checked } })} />{s('auto')}
            </label>
            {draft.vacation.enabled && <>
                <label className="settings-field">{s('message')}
                    <textarea rows={4} maxLength={4096} value={draft.vacation.message} onChange={event =>
                        setDraft({ ...draft, vacation: { ...draft.vacation, message: event.target.value } })} />
                </label>
                <label className="settings-field">{s('days')}
                    <input type="number" min={1} max={365} value={draft.vacation.days || ''} onChange={event =>
                        setDraft({ ...draft, vacation: { ...draft.vacation, days: Number(event.target.value) } })} />
                </label>
            </>}
            {external && <label className="settings-toggle settings-warning"><input type="checkbox" checked={replace}
                onChange={event => setReplace(event.target.checked)} />{s('replace')}</label>}
            <div className="settings-actions"><button className="mc-btn mc-primary" disabled={external ? !replace : !dirty}
                onClick={() => void run(true)}>{s('apply')}</button></div>
        </fieldset>}
        {notice && <p role="status">{notice}</p>}
        {error && <p className="mc-error" role="alert">{error}</p>}
    </section>;
}
