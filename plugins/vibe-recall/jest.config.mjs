export default {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.mjs'],
  globalSetup: './tests/global-setup.mjs',
  globalTeardown: './tests/global-teardown.mjs',
  transform: {}
};
