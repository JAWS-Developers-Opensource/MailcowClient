// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../src/ui/src/contexts/ThemeProvider';
import { useTheme } from '../src/ui/src/contexts/ThemeContext';
import { LanguageProvider } from '../src/ui/src/contexts/LanguageProvider';
import { useLanguage } from '../src/ui/src/contexts/LanguageContext';
import PaneSeparator from '../src/ui/src/pages/Mail/PaneSeparator';
import { usePaneWidth } from '../src/ui/src/pages/Mail/usePaneWidth';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function Preferences() {
    const {t,language,setLanguage}=useLanguage();
    const {preference,setPreference}=useTheme();
    const pane=usePaneWidth('test-width',204,145,320);
    return <><button onClick={() => setLanguage(language === 'de' ? 'it' : 'de')}>{t('mail.search')}</button>
        <button onClick={() => setPreference('light')}>{preference}</button>
        <PaneSeparator controls="test-pane" label="Resize" {...pane}/><div id="test-pane"/></>;
}
const mount = () => render(<ThemeProvider><LanguageProvider><Preferences/></LanguageProvider></ThemeProvider>);
it('follows OS theme until overridden; persists language, explicit theme and keyboard pane sizes',() => {
    let dark = false;
    const stored=new Map<string,string>();
    vi.stubGlobal('localStorage',{getItem:(key:string) => stored.get(key) || null,setItem:(key:string,value:string) => stored.set(key,value)});
    const query=new EventTarget();
    vi.stubGlobal('matchMedia',() => Object.assign(query,{get matches(){return dark;}}));
    const view=mount();
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dataset.theme).toBe('light');
    dark=true;
    Object.assign(query,{matches:dark});
    act(() => query.dispatchEvent(new Event('change')));
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(screen.getByRole('button',{name:'system'}));
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByRole('button',{name:'Search this folder'}));
    expect(document.documentElement.lang).toBe('de');
    fireEvent.click(screen.getByRole('button',{name:'Diesen Ordner durchsuchen'}));
    fireEvent.keyDown(screen.getByRole('separator'),{key:'ArrowRight'});
    view.unmount(); mount();
    expect(document.documentElement.lang).toBe('it');
    expect(screen.getByRole('button',{name:'Cerca nella cartella'})).toBeTruthy();
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('216');
    expect(document.documentElement.dataset.theme).toBe('light');
});
