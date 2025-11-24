module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
    project: './tsconfig.json',
  },
  plugins: ['@typescript-eslint'],
  rules: {
    // Custom rule: Prevent inline SQL queries in route files
    'no-restricted-syntax': [
      'error',
      {
        selector: 'CallExpression[callee.property.name="query"][callee.object.name="AppDataSource"]',
        message: 'SQL queries must be in src/queries/ directory. Use query functions from queries module instead.',
      },
    ],
  },
  overrides: [
    {
      // Allow AppDataSource.query in scripts and migrations
      files: ['**/scripts/**/*.ts', '**/migrations/**/*.ts'],
      rules: {
        'no-restricted-syntax': 'off',
      },
    },
    {
      // Allow AppDataSource.query in queries directory itself
      files: ['**/queries/**/*.ts'],
      rules: {
        'no-restricted-syntax': 'off',
      },
    },
  ],
};

