import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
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
});
