import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'dev-dist/**/*',
      'node_modules/**/*',
      'src/**/*',
      'server.ts',
      'vite.config.ts',
      'firestore.rules.test.ts'
    ]
  },
  firebaseRulesPlugin.configs['flat/recommended']
];
