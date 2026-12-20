import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Shared packages are imported as source. zod is deduped so the contracts resolve this service's copy.
export default defineConfig({
  resolve: {
    alias: {
      '@oddjobs/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
      '@oddjobs/policy': fileURLToPath(new URL('../../packages/policy/src/index.ts', import.meta.url)),
    },
    dedupe: ['zod'],
  },
});
