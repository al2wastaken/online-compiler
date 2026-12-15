import { defineConfig } from 'vitest/config';

// Varsayılan testler Docker konteyneri çalıştırmaz, ama test/api/** geliştirme Postgres'ini ister
// (docker compose -f docker-compose.dev.yml up -d; ayrı "onlinecompiler_test" veritabanı kendiliğinden oluşturulur).
// Gerçek konteynerli testler: pnpm test:security (vitest.security.config.ts)
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/security/**', '**/node_modules/**'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
