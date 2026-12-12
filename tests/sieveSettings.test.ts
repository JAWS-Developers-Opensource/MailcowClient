// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import LanguageProvider from '../src/ui/src/contexts/LanguageProvider';
import SieveSettings from '../src/ui/src/pages/Settings/SieveSettings';
import DesktopPreferencesForm from '../src/ui/src/pages/Settings/DesktopPreferencesForm';
import { emptyDocument, type SieveBridge, type SieveSnapshot } from '../src/electron/core/sieve';
import { defaultPreferences, type DesktopBridge } from '../src/electron/core/desktop';

afterEach(() => {
    cleanup();
    window.localStorage?.clear();
    vi.unstubAllGlobals();
});

it('shows only offered actions and requires explicit consent to replace a foreign script', async () => {
    const snapshot: SieveSnapshot = {
        activeName: 'SOGo', activeSource: 'keep;\r\n', document: emptyDocument(),
        revision: '1'.repeat(64), managed: false, extensions: [],
    };
    const sieve = {
        load: vi.fn<SieveBridge['load']>().mockResolvedValue(snapshot),
        apply: vi.fn<SieveBridge['apply']>().mockRejectedValue(new Error('Activation denied')),
    };
    vi.stubGlobal('electron', { sieve });
    const user = userEvent.setup();
    render(createElement(SieveSettings), { wrapper: LanguageProvider });
    await user.click(screen.getByRole('button', { name: 'Load filters' }));
    expect(await screen.findByRole('button', { name: 'Export active script' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Automatic reply' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getByRole('option', { name: 'Move to folder' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Contains' }), 'orders');
    const apply = screen.getByRole('button', { name: 'Apply to mailbox' });
    expect(apply).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /replace my active external script/i }));
    await user.click(apply);
    expect(sieve.apply).toHaveBeenCalledWith({
        revision: snapshot.revision, replaceExternal: true,
        document: { ...emptyDocument(), rules: [{ field: 'subject', contains: 'orders', action: 'keep', folder: '' }] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Activation denied');
    expect(screen.queryByText('The server confirmed the active script.')).not.toBeInTheDocument();
});

it('retains failed account-preference edits and sends only the changed preference on retry', async () => {
    const desktop = {
        getPreferences: vi.fn<DesktopBridge['getPreferences']>().mockResolvedValue(defaultPreferences),
        updatePreferences: vi.fn<DesktopBridge['updatePreferences']>()
            .mockRejectedValueOnce(new Error('Could not persist preferences'))
            .mockResolvedValueOnce({ ...defaultPreferences, signature: 'Alex', paused: true }),
    };
    vi.stubGlobal('electron', { desktop });
    const user = userEvent.setup();
    render(createElement(DesktopPreferencesForm), { wrapper: LanguageProvider });
    const signature = await screen.findByRole('textbox', { name: 'Signature' });
    await user.type(signature, 'Alex');
    const save = screen.getByRole('button', { name: 'Save preferences' });
    await user.click(save);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not persist preferences');
    expect(signature).toHaveValue('Alex');
    expect(screen.queryByText('Preferences saved for this account.')).not.toBeInTheDocument();
    await user.click(save);
    expect(desktop.updatePreferences).toHaveBeenLastCalledWith({ signature: 'Alex' });
    expect(await screen.findByText('Preferences saved for this account.')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Pause background notifications' })).toBeChecked();
});
