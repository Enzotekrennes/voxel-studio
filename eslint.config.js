/**
 * ESLint flat configuration: strict type-aware TypeScript rules, React hooks rules and
 * mandatory documentation blocks. Formatting is left to Prettier and is not linted here.
 * Build output, test output, hidden folders and the documentation site are not linted.
 */
import js from '@eslint/js';
import jsdoc from 'eslint-plugin-jsdoc';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'playwright-report',
      'test-results',
      // The documentation site is a project of its own, outside `tsconfig.json`.
      'documentation',
      // Hidden folders, at any depth, belong to local tools (temporary working copies,
      // editor caches) and never hold project sources.
      '**/.*/',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.config.{js,ts}', 'vitest.setup.ts', 'e2e/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    plugins: { jsdoc },
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          require: {
            FunctionDeclaration: true,
            ClassDeclaration: true,
            MethodDefinition: true,
          },
          contexts: [
            'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > ArrowFunctionExpression',
          ],
        },
      ],
      // Types live in the TypeScript signature; repeating them in comments lets them drift.
      'jsdoc/no-types': 'error',
    },
  },
);
