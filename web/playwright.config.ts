import { defineConfig } from '@playwright/test';

// Three ports, each from the environment, so that two runs on one machine do
// not meet: the mock server, the app in mock mode, and the app against a pool.
const port = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
const MOCK_PORT = port('E2E_MOCK_PORT', 8787);
const APP_PORT = port('E2E_APP_PORT', 5173);
const POOL_PORT = port('E2E_POOL_PORT', 5174);

/** The address of the mock server, of the app in mock mode, and of the app against a pool. */
export const MOCK_API = `http://127.0.0.1:${MOCK_PORT}`;
export const MOCK_APP = `http://localhost:${APP_PORT}`;
export const POOL_APP = `http://localhost:${POOL_PORT}`;

const viteBin = 'node node_modules/vite/bin/vite.js';

// `npm run e2e` drives a real browser through the app, on mocks, and saves
// screenshots. It is not part of `npm test`.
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
      // The mock server of web/mock. One that already runs on the port is used as it is.
      command: 'npm start',
      cwd: 'mock',
      url: `${MOCK_API}/__mock/personas`,
      reuseExistingServer: true,
      env: { MOCK_PORT: String(MOCK_PORT) },
    },
    {
      command: `${viteBin} --mode mock --port ${APP_PORT} --strictPort`,
      url: MOCK_APP,
      reuseExistingServer: false,
      env: { VITE_API_URL: MOCK_API },
    },
    {
      // The same app against a pool, for the Authenticator screens. The ids
      // have the shape of real ones and belong to no pool: the page renders
      // the forms and sends nothing.
      command: `${viteBin} --port ${POOL_PORT} --strictPort`,
      url: POOL_APP,
      reuseExistingServer: false,
      env: {
        VITE_AUTH_MODE: '',
        VITE_API_URL: MOCK_API,
        VITE_USER_POOL_ID: 'ap-south-1_EXAMPLE00',
        VITE_USER_POOL_CLIENT_ID: 'exampleclientid0000000000',
        VITE_REGION: 'ap-south-1',
      },
    },
  ],
});
