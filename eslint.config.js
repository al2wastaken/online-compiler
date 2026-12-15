import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // Eski .NET sürümü ve üretilen dosyalar denetlenmez
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.svelte-kit/**',
      'OnlineCompiler/**',
      'OnlineCompiler.Core/**',
      'tests/OnlineCompiler.SecurityTests/**',
      'docker/**',
      'deploy/out/**',
      'Sunum/**',
      'packages/*',
      '!packages/shared',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Tanımsız değişkenleri TypeScript zaten yakalar; düz .mjs betikleri Node globallerini kullanır
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
    },
  },
);
