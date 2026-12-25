import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

/** Module boundaries: a layer may import only what is listed in AGENTS.md. */
const forbid = (files, ...groups) => ({ files, rules: { 'no-restricted-imports': ['error', { patterns: groups.map((group) => ({ group: [group], message: 'See "Katmanlar" in AGENTS.md.' })) }] } });

export default ts.config(
  { ignores: ['.output', '.wxt', 'public', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [ts.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { 'react-hooks': hooks },
    rules: {
      ...hooks.configs.recommended.rules,
      // Loading data on mount sets state only after an await; the rule cannot tell the two apart.
      'react-hooks/set-state-in-effect': 'off',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-eval': 'error',
      'no-restricted-properties': ['error', ...['innerHTML', 'outerHTML', 'insertAdjacentHTML'].map((property) => ({ property, message: 'Build DOM nodes; page text is untrusted.' }))],
    },
  },
  { files: ['tests/**'], extends: [ts.configs.disableTypeChecked], rules: { 'no-restricted-properties': 'off', '@typescript-eslint/no-explicit-any': 'off', 'no-empty-pattern': 'off', '@typescript-eslint/switch-exhaustiveness-check': 'off', '@typescript-eslint/no-floating-promises': 'off', 'react-hooks/rules-of-hooks': 'off' } },
  { files: ['scripts/**', '*.js'], languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly', Buffer: 'readonly' } } },
  forbid(['src/core/**'], '**/background/**', '**/cards/**', '**/content/**', '**/panel/**', '**/options/**', '**/ui/**'),
  forbid(['src/providers/**'], '**/background/**', '**/cards/**', '**/db/**', '**/content/**', '**/panel/**', '**/options/**', '**/ui/**'),
  forbid(['src/db/**'], '**/background/**', '**/cards/**', '**/content/**', '**/panel/**', '**/options/**', '**/providers/**', '**/ui/**'),
  forbid(['src/cards/**'], '**/background/**', '**/content/**', '**/panel/**', '**/options/**', '**/ui/**'),
  forbid(['src/content/**'], '**/background/**', '**/cards/**', '**/db/**', '**/panel/**', '**/options/**'),
  forbid(['src/background/**'], '**/content/**', '**/panel/**', '**/options/**', '**/ui/**'),
);
