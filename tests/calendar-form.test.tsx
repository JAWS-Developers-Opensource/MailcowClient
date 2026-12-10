// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import NewEventComponent from '../src/ui/src/components/cal/NewEventComponent';

vi.mock('../src/ui/src/contexts/LanguageContext', () => ({
    useLanguage: () => ({ language: 'en', t: (key: string) => key }),
}));

afterEach(cleanup);

it('keeps recurrence and reminders available for an all-day event', () => {
    render(<NewEventComponent
        newEvent={{
            title: '', description: '', location: '', startDate: '2026-12-10', startTime: '09:00',
            endDate: '2026-12-11', endTime: '10:00', allDay: true, calendarIndex: 0,
            recurrence: '', attendees: '', alarm: '',
        }}
        setNewEvent={vi.fn()} handleSaveEvent={vi.fn()} closePopup={vi.fn()} flatCalendars={[]}
    />);
    expect(screen.getByLabelText('Repeat')).toBeTruthy();
    expect(screen.getByLabelText('Reminder (minutes before)')).toBeTruthy();
    expect(screen.queryByLabelText('cal.endTime')).toBeNull();
});
