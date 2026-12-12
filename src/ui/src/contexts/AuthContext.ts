import { createContext, useContext } from 'react';
import type { AccountPublic } from '../../../electron/core/auth-contract';

type AuthState = {
    account: AccountPublic | null; user: { email: string; host: string; accountId: string; id: number; name: string; surname: string };
    loading: boolean; isAuthenticated: boolean; restoreError: Error | null;
    login: (account: AccountPublic) => void; logout: () => Promise<void>;
    switchAccount: (id: string) => Promise<void>; removeAccount: (id: string) => Promise<void>;
};

export const AuthContext = createContext<AuthState | undefined>(undefined);

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used within an AuthProvider');
    return context;
};
