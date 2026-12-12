// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNotification } from '../src/ui/src/contexts/NotificationContext';
import NotificationProvider from '../src/ui/src/contexts/NotificationProvider';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps each notification deadline when another is added and cancels timers on unmount', () => {
    vi.useFakeTimers();
    function Trigger() {
        const { addNotification } = useNotification();
        return <button onClick={() => addNotification('', `Message ${Date.now()}`, 'info')}>Add</button>;
    }
    const view = render(<NotificationProvider><Trigger /></NotificationProvider>);
    fireEvent.click(screen.getByText('Add'));
    const first = screen.getByText(/^Message /);
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.click(screen.getByText('Add'));
    act(() => vi.advanceTimersByTime(2500));
    expect(first.closest('.mc-notif')?.classList.contains('mc-notif--exit')).toBe(true);
    expect(screen.getAllByText(/^Message /)).toHaveLength(2);
    act(() => vi.advanceTimersByTime(280));
    expect(screen.getAllByText(/^Message /)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    act(() => vi.advanceTimersByTime(280));
    expect(screen.queryByText(/^Message /)).toBeNull();
    fireEvent.click(screen.getByText('Add'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
});
