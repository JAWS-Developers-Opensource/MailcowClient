import React, { useCallback, useState, useEffect, useRef, ReactNode } from 'react';
import { NotificationContext } from './NotificationContext';
import './NotificationContext.css';

const DURATION = 4500;

type NotifEntry = {
    id: number;
    title: string;
    message: string;
    type: 'success' | 'error' | 'info';
    createdAt: number;
};

const NotificationItem: React.FC<{ notif: NotifEntry; onClose: (id: number) => void }> = ({ notif, onClose }) => {
    const [progress, setProgress] = useState(100);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startRef = useRef(Date.now());
    const [exiting, setExiting] = useState(false);

    const doClose = useCallback(() => {
        if (closeTimerRef.current !== null) return;
        if (intervalRef.current !== null) clearInterval(intervalRef.current);
        setExiting(true);
        closeTimerRef.current = setTimeout(() => onClose(notif.id), 280);
    }, [notif.id, onClose]);

    useEffect(() => {
        startRef.current = Date.now();
        intervalRef.current = setInterval(() => {
            const elapsed = Date.now() - startRef.current;
            const remaining = Math.max(0, 100 - (elapsed / DURATION) * 100);
            setProgress(remaining);
            if (remaining <= 0) {
                if (intervalRef.current) clearInterval(intervalRef.current);
                doClose();
            }
        }, 50);
        return () => {
            if (intervalRef.current !== null) clearInterval(intervalRef.current);
            if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current);
        };
    }, [doClose]);

    const icon = notif.type === 'success' ? '✓' : notif.type === 'error' ? '✕' : 'ℹ';

    return (
        <div className={`mc-notif mc-notif--${notif.type}${exiting ? ' mc-notif--exit' : ''}`}>
            <div className="mc-notif-icon">{icon}</div>
            <div className="mc-notif-body">
                {notif.title && <div className="mc-notif-title">{notif.title}</div>}
                <div className="mc-notif-message">{notif.message}</div>
            </div>
            <button className="mc-notif-close" onClick={doClose} aria-label="Close">✕</button>
            <div className="mc-notif-progress">
                <div className="mc-notif-bar" style={{ width: `${progress}%` }} />
            </div>
        </div>
    );
};

const NotificationProvider = ({ children }: { children: ReactNode }) => {
    const [notifications, setNotifications] = useState<NotifEntry[]>([]);
    const counterRef = useRef(0);

    const addNotification = useCallback((title: string, message: string, type: 'success' | 'error' | 'info') => {
        const id = ++counterRef.current;
        setNotifications((prev) => [...prev.slice(-4), { id, title, message, type, createdAt: Date.now() }]);
    }, []);

    const removeNotification = useCallback((id: number) => {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, []);

    return (
        <NotificationContext.Provider value={{ addNotification }}>
            {children}
            <div className="mc-notif-container">
                {notifications.map((n) => (
                    <NotificationItem key={n.id} notif={n} onClose={removeNotification} />
                ))}
            </div>
        </NotificationContext.Provider>
    );
};

export default NotificationProvider;
