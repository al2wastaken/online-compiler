import { defineConfig } from 'vitest/config';

// Varsayılan testler Docker gerektirmez. Gerçek konteynerli testler: pnpm test:security (vitest.security.config.ts)
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/security/**', '**/node_modules/**'],
  },
});
