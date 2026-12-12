import { createContext, useContext } from 'react';
import type { NotificationContextProps } from '../types/notification.types';

export const NotificationContext = createContext<NotificationContextProps | undefined>(undefined);

export const useNotification = () => {
    const context = useContext(NotificationContext);
    if (!context) throw new Error('useNotification must be used within a NotificationProvider');
    return context;
};
