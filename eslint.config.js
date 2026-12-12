import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const recommended = firebaseRulesPlugin.configs['flat/recommended'];

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.omniagent_data/**/*', 'src/**/*', 'server.ts'],
  },
  ...(Array.isArray(recommended) ? recommended : [recommended]),
];
