import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// `npm run dev:mock` runs the app against the mock server of web/mock. The
// values are set here and not in an env file, because the repository ignores
// every file named .env*. A value already in the environment wins.
const MOCK_MODE = { VITE_AUTH_MODE: 'mock', VITE_API_URL: 'http://127.0.0.1:8787' };

export default defineConfig(({ mode }) => {
  if (mode === 'mock') {
    for (const [name, value] of Object.entries(MOCK_MODE)) process.env[name] ??= value;
  }
  return config;
});

const config = {
  plugins: [react()],
  resolve: {
    alias: {
      // The contract package is source, not an installed package. It imports
      // zod, and a release has no node_modules beside it, so zod is ours.
      '@oddjobs/contracts': here('../packages/contracts/src/index.ts'),
      zod: here('./node_modules/zod'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [here('..')] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
  },
};
