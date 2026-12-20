import { defineConfig } from '@playwright/test';

/** The address of the app in mock mode, and of the app against a pool. */
export const MOCK_APP = 'http://localhost:5173';
export const POOL_APP = 'http://localhost:5174';

const viteBin = 'node node_modules/vite/bin/vite.js';

// `npm run e2e` drives a real browser through the sign-in and the feed, on
// mocks, and saves screenshots. It is not part of `npm test`.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  },
  webServer: [
    {
      // The mock server of web/mock. One that already runs is used as it is.
      command: 'npm start',
      cwd: 'mock',
      url: 'http://127.0.0.1:8787/__mock/personas',
      reuseExistingServer: true,
    },
    {
      command: `${viteBin} --mode mock --port 5173 --strictPort`,
      url: MOCK_APP,
      reuseExistingServer: false,
    },
    {
      // The same app against a pool, for the Authenticator screens. The ids
      // have the shape of real ones and belong to no pool: the page renders
      // the forms and sends nothing.
      command: `${viteBin} --port 5174 --strictPort`,
      url: POOL_APP,
      reuseExistingServer: false,
      env: {
        VITE_AUTH_MODE: '',
        VITE_API_URL: 'http://127.0.0.1:8787',
        VITE_USER_POOL_ID: 'ap-south-1_EXAMPLE00',
        VITE_USER_POOL_CLIENT_ID: 'exampleclientid0000000000',
        VITE_REGION: 'ap-south-1',
      },
    },
  ],
});
