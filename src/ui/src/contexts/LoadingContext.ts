import { createContext, useContext } from 'react';

interface LoadingContextProps {
    setLoadingStatus: (status: boolean) => void;
    loading: boolean;
}

export const LoadingContext = createContext<LoadingContextProps | undefined>(undefined);

export const useLoading = () => {
    const context = useContext(LoadingContext);
    if (!context) throw new Error('useLoading must be used within a LoadingProvider');
    return context;
};
