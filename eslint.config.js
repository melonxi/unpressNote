const js = require('@eslint/js')
const globals = require('globals')

const commonRules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', {
    argsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
  }],
}

module.exports = [
  {
    ignores: ['dist/**', 'dist_electron/**', 'node_modules/**', 'resources/**'],
  },
  {
    files: [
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
]
