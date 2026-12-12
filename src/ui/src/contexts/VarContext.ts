import { createContext, useContext } from 'react';
import type { VarsContextType } from '../types/var.types';

export const VarContext = createContext<VarsContextType | undefined>(undefined);

export const useVars = () => {
    const context = useContext(VarContext);
    if (!context) throw new Error('useNotification must be used within a NotificationProvider');
    return context;
};
