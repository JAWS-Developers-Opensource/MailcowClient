// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { exportText } from '../src/ui/src/components/cal/davUi';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('sanitizes the exported filename and releases its temporary URL', () => {
    vi.useFakeTimers();
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:fictional', revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
        expect(this.download).toBe('family__contacts.vcf');
    });
    exportText('family/\u0001contacts.vcf', 'fictional', 'text/vcard');
    expect(click).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fictional');
});
