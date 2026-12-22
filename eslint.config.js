import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'dist-react', 'dist-electron', 'dist-preview', 'coverage', 'playwright-report', 'test-results'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // The plugin's recommended set now adds React Compiler rules, which this code does not follow yet.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    // Security guard rails. If a rule blocks a change, discuss it in review instead of disabling it.
    files: ['src/**/*.{ts,tsx,cts}'],
    languageOptions: { parser: tseslint.parser },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': ['error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Render text, or sanitized mail in the sandboxed reader frame.' },
        { selector: "AssignmentExpression[left.property.name=/^(inner|outer)HTML$/]", message: 'Only sanitized HTML may reach the DOM; see formattedHtml().' },
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: 'Only sanitized HTML may reach the DOM; see formattedHtml().' },
        { selector: "Property[key.name='rejectUnauthorized'][value.value!=true]", message: 'TLS certificates must always be verified.' },
        { selector: "Property[key.name=/^(nodeIntegration|webviewTag|allowRunningInsecureContent)$/][value.value!=false]", message: 'Keep the renderer isolated from Node.js.' },
        { selector: "Property[key.name=/^(contextIsolation|sandbox|webSecurity)$/][value.value!=true]", message: 'Keep the renderer isolated from Node.js.' },
        { selector: "MemberExpression[object.name='Math'][property.name='random']", message: 'Use crypto.randomUUID() for identifiers.' },
      ],
    },
  },
  {
    files: ['src/electron/**/*.ts'],
    ignores: ['src/electron/utils.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [{ name: 'electron', importNames: ['ipcMain'], message: 'Register IPC with trustedHandle(), which checks the sender.' }] }],
    },
  },
)
