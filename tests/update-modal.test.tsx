// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import UpdateModal from '../src/ui/src/components/frame/UpdateModal';
import LanguageProvider from '../src/ui/src/contexts/LanguageContext';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (ready: boolean, onDismiss = vi.fn()) => {
    render(<LanguageProvider><UpdateModal ready={ready} currentVersion="1.2.3" latestVersion="1.2.4" releaseName="" releaseNotes=""
        releaseUrl="https://github.com/JAWS-Developers-Opensource/MailcowClient/releases/tag/v1.2.4" onDismiss={onDismiss} /></LanguageProvider>);
    return onDismiss;
};

it('only links to the release when no installer is ready', () => {
    show(false);
    expect(screen.queryByRole('button', { name: 'Install now' })).toBeNull();
    expect(screen.getByRole('link', { name: 'View release' })).toBeTruthy();
});
it('cannot be dismissed while installing and allows a retry after a failure', async () => {
    let fail = (_error: Error) => {};
    const installUpdate = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    vi.stubGlobal('electron', { installUpdate });
    const onDismiss = show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Install now' }));
    expect(screen.getByRole('button', { name: 'Installing…' })).toHaveProperty('disabled', true);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onDismiss).not.toHaveBeenCalled();
    fail(new Error('refused'));
    expect((await screen.findByRole('alert')).textContent).toContain('not installed');
    fireEvent.click(screen.getByRole('button', { name: 'Install now' }));
    expect(installUpdate).toHaveBeenCalledTimes(2);
});
