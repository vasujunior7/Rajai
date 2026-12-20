import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Absolute targets: Vite uses a relative alias target as written, so it would break from another folder.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Shared packages are imported as source. zod resolves from this package's own node_modules.
export default defineConfig({
  resolve: {
    alias: {
      '@oddjobs/policy': here('../../packages/policy/src/index.ts'),
      '@oddjobs/contracts': here('../../packages/contracts/src/index.ts'),
      zod: here('./node_modules/zod'),
    },
  },
});
