import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: ['error', 'always'],
      // Text from an extension must never run.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      // Log lines go through src/lib/server/log.ts, which leaves out the extension.
      'no-console': 'error',
    },
  },
  {
    files: ['scripts/**', '.claude/**'],
    rules: { 'no-console': 'off' },
  },
  {
    // The engine also runs in the browser.
    files: ['src/lib/engine/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['node:*', '@/lib/server/*', 'next', 'next/*'] }],
      'no-restricted-globals': ['error', 'Buffer', 'process'],
    },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'coverage/**', 'next-env.d.ts', 'docs/**']),
]);
