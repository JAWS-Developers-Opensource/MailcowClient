import { createContext, useContext, useState, type ReactNode, useEffect, useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { AccountPublic } from '../../../electron/core/auth-contract';
import LoadingScreen from '../components/frame/LoadingScreenComponent';
type AuthState = {
    account: AccountPublic | null; user: { email: string; host: string; accountId: string; id: number; name: string; surname: string };
    loading: boolean; isAuthenticated: boolean; restoreError: Error | null;
    login: (account: AccountPublic) => void; logout: () => Promise<void>;
    switchAccount: (id: string) => Promise<void>; removeAccount: (id: string) => Promise<void>;
};
const AuthContext = createContext<AuthState | undefined>(undefined);

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const nav = useNavigate();
    const [loading, setLoading] = useState(true);
    const [account, setAccount] = useState<AccountPublic | null>(null);
    const [restoreError, setError] = useState<Error | null>(null);
    const generation = useRef(0);
    useEffect(() => {
        let mounted = true;
        const seq = ++generation.current;
        Promise.resolve().then(() => window.electron.auth.restore()).then(current => {
            if (mounted && generation.current === seq) setAccount(current);
        }, (e: unknown) => {
            if (mounted && generation.current === seq) setError(e instanceof Error ? e : new Error('auth/network'));
        }).finally(() => { if (mounted && generation.current === seq) setLoading(false); });
        return () => { mounted = false; };
    }, []);
    const login = (next: AccountPublic) => {
        ++generation.current;
        setAccount(next); setLoading(false); setError(null);
        nav('/mail', { replace: true });
    };
    const logout = async () => {
        const seq = ++generation.current;
        await window.electron.auth.logout();
        if (generation.current === seq) { setAccount(null); setLoading(false); nav('/auth', { replace: true }); }
    };
    const switchAccount = async (id: string) => {
        const seq = ++generation.current;
        const next = await window.electron.auth.switchAccount({ id });
        if (generation.current === seq) { setAccount(next); setError(null); }
    };
    const removeAccount = async (id: string) => {
        await window.electron.auth.remove({ id });
        if (account?.id === id) { setAccount(null); nav('/auth', { replace: true }); }
    };
    const user = { email: account?.email ?? '', host: account?.host ?? '', accountId: account?.id ?? '', id: 0, name: '', surname: '' };
    return (
        <AuthContext.Provider value={{ account, user, isAuthenticated: !!account, login, logout, switchAccount, removeAccount, loading, restoreError }}>
            {children}
        </AuthContext.Provider>
    );
};


export const RequireAuth = ({ children }: { children: ReactNode }) => {
    const { isAuthenticated, loading } = useAuth();

    if (loading) {
        return <LoadingScreen />;
    }

    if (!isAuthenticated) {
        return (<Navigate to="/auth" replace />)
    }

    return <AccountBoundary>{children}</AccountBoundary>;
};

function AccountBoundary({ children }: { children: ReactNode }) {
    const { account } = useAuth();
    return <div key={account?.id} style={{ display: 'contents' }}>{children}</div>;
}
