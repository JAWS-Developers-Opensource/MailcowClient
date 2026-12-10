import React from 'react';
import Sidebar from './SideBarComponent';
import './MainFrameComponent.css';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';

const MainFrameComponent = ({ children }: { children: React.ReactNode}) => {
    const { t } = useLanguage();
    const { account } = useAuth();
    return (
        <div className="frame">
            <button type="button" className="skip-content" onClick={() => document.getElementById('main-content')?.focus()}>{t('app.skip')}</button>
            <Sidebar />
            <main id="main-content" tabIndex={-1} key={account?.id} className="frame-content">{children}</main>
        </div>
    );
};

export default MainFrameComponent;
