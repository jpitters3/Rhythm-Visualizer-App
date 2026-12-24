import globals from 'globals';

// Tables whose queries all live in js/data/; add each one as it moves there
const DATA_TABLES = ['patterns', 'pattern_versions', 'compositions', 'composition_sections',
  'courses', 'sections', 'lessons', 'user_courses', 'user_lesson_progress', 'user_handpans'];

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'playwright-report/**',
      'test-results/**',
      'supabase/.temp/**',
      'docs/**',
      '**/*.min.js',
    ],
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        __PANAFIDE_BUILD__: 'readonly', // vite-plugins/build-version.js
        __PANAFIDE_NOTES__: 'readonly',
      },
    },
    rules: {
      // Catches leftover imports/variables from refactors — the #1 thing
      // no tooling in this repo currently catches.
      'no-unused-vars': ['warn', {
        args: 'none', // unused function params are common/fine here (event handlers, interface consistency)
        varsIgnorePattern: '^_',
        caughtErrors: 'none',
      }],
      // console.warn/error are the codebase's normal error-handling
      // convention (183 existing uses) — only flag stray console.log
      // debug statements.
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    files: ['js/**/*.js'],
    ignores: ['js/data/**'],
    rules: {
      'no-restricted-syntax': ['error', ...DATA_TABLES.map(table => ({
        selector: `CallExpression[callee.property.name='from'][arguments.0.value='${table}']`,
        message: `Query '${table}' through js/data/, not here.`,
      }))],
    },
  },
];
