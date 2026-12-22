import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    test: {
        include: ['tests/**/*.test.{ts,tsx}'],
        environment: 'node',
        clearMocks: true,
        restoreMocks: true,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'lcov', 'html'],
            // The whole native side is measured. Raise these numbers when coverage improves; never lower them.
            include: ['src/electron/**/*.ts'],
            thresholds: {
                lines: 70, branches: 60,
                'src/electron/core/**': { lines: 90, branches: 80 },
                'src/electron/{security,utils,mail-ipc,mail-attachments,storage}.ts': { lines: 85, branches: 60 },
            },
        },
    },
});
