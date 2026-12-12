import { createContext, useContext } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
type ThemeContextType = {
    theme: 'light' | 'dark';
    preference: ThemePreference;
    setPreference: (value: ThemePreference) => void;
    toggleTheme: () => void;
};

export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function useTheme() {
    const value = useContext(ThemeContext);
    if (!value) throw new Error('useTheme requires ThemeProvider');
    return value;
}
