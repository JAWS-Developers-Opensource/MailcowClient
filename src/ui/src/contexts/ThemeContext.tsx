import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
type ThemeContextType = {
    theme: 'light' | 'dark';
    preference: ThemePreference;
    setPreference: (value: ThemePreference) => void;
    toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function useTheme() {
    const value = useContext(ThemeContext);
    if (!value) throw new Error('useTheme requires ThemeProvider');
    return value;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [preference, set] = useState<ThemePreference>(() => {
        const saved = localStorage.getItem('mc_theme');
        return saved === 'light' || saved === 'dark' ? saved : 'system';
    });
    const [darkSystem, setDarkSystem] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
    const theme = preference === 'system' ? darkSystem ? 'dark' : 'light' : preference;
    useLayoutEffect(() => {
        const query = window.matchMedia?.('(prefers-color-scheme: dark)');
        if (!query) return;
        const changed = () => setDarkSystem(query.matches);
        changed();
        query.addEventListener('change', changed);
        return () => query.removeEventListener('change', changed);
    }, []);
    useLayoutEffect(() => {
        document.documentElement.dataset.theme = theme;
    }, [theme]);
    const setPreference = useCallback((value: ThemePreference) => {
        set(value);
        localStorage.setItem('mc_theme', value);
    }, []);
    return <ThemeContext.Provider value={{ preference, theme, setPreference, toggleTheme: () => setPreference(theme === 'dark' ? 'light' : 'dark') }}>{children}</ThemeContext.Provider>;
}
