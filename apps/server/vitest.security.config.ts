import { defineConfig } from 'vitest/config';

// Gerçek Docker konteynerlerinde çalışan güvenlik testleri. Dil imajları kurulu olmalı.
export default defineConfig({
  test: {
    include: ['test/security/**/*.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 60_000,
    // Dosyalar sırayla: her dosyanın kendi runner'ı ve eşzamanlılık sınırı var
    fileParallelism: false,
    maxConcurrency: 6,
  },
});
