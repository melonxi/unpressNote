const js = require('@eslint/js')
const globals = require('globals')
const tseslint = require('typescript-eslint')
const vueParser = require('vue-eslint-parser')

const commonRules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', {
    argsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
  }],
}

const typeScriptRules = {
  ...js.configs.recommended.rules,
  // TypeScript resolves declaration namespaces such as NodeJS; ESLint's core
  // no-undef rule does not understand type-only references.
  'no-undef': 'off',
  'no-unused-vars': 'off',
  '@typescript-eslint/no-unused-vars': ['error', {
    argsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
  }],
  '@typescript-eslint/ban-ts-comment': 'error',
  '@typescript-eslint/no-explicit-any': 'error',
}

module.exports = [
  {
    ignores: ['dist/**', 'dist_electron/**', 'node_modules/**', 'resources/**'],
  },
  {
    files: [
      'electron/preload.ts',
      'electron/aiGeneration/**/*.js',
      'electron/embedding/**/*.js',
      'electron/knowledge/**/*.js',
      'electron/mcp/**/*.js',
      'electron/rag/**/*.js',
      'electron/security/**/*.js',
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: commonRules,
  },
  {
    files: ['electron/preload.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: [
      'src/metrics/**/*.js',
      'src/rag/**/*.js',
      'src/services/aiGeneration/**/*.js',
      'src/services/noteProposals/**/*.js',
      'src/store/agentProposal*.js',
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: commonRules,
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parser: tseslint.parser,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: typeScriptRules,
  },
  {
    files: ['src/components/Text.vue', 'slash/**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
      },
      globals: globals.browser,
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: typeScriptRules,
  },
]
