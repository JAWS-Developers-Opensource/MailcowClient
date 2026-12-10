import React from "react";
import "./LoadingScreenComponent.css";
import { useLanguage } from '../../contexts/LanguageContext';
import logo from '../../../images/desktopIcon.png';

const LoadingScreen: React.FC = () => {
    const { t } = useLanguage();
    return (
        <div className="loading-container" role="status">
            <img src={logo} alt="Mailcow" />
            <div>{t('app.loading')}</div>
        </div>
    );
};

export default LoadingScreen;
