import { useLanguage } from '../../contexts/LanguageContext';
import type { DavBridge } from '../../../../electron/core/davTypes';

export const dav = () => window.electron as Window['electron'] & DavBridge;
export const useDavText = () => {
    const { language } = useLanguage();
    return (en: string, it: string, de: string) => language === 'it' ? it : language === 'de' ? de : en;
};
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
export const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export function exportText(name: string, text: string, type: string) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = Array.from(name, character => character.charCodeAt(0) < 32 ? '_' : character)
        .join('').replace(/[\\/:*?"<>|]/g, '_');
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
