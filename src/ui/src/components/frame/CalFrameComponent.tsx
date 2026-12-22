import React from 'react';
import './CalFrameComponent.css';
import { CalSideBarComponent } from '../cal/CalSideBarComponent';

const CalFrameComponent = ({ children }: { children: React.ReactNode}) => {
    return (
        <div className="mc-workspace">
            <CalSideBarComponent />
            <div className="cal-frame-content">{children}</div>
        </div>
    );
};

export default CalFrameComponent;
