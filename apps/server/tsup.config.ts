import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/db/migrate.ts', 'src/db/import-legacy.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // @oc/shared TypeScript kaynağı derleme içine alınır; diğer bağımlılıklar node_modules'tan okunur
  noExternal: ['@oc/shared'],
});
