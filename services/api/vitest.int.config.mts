import { defineConfig, mergeConfig } from 'vitest/config';
import unit from './vitest.config.mts';

// The tests that need a real table. `npm run test:int` runs them and `npm test` does not.
export default mergeConfig(
  unit,
  defineConfig({
    test: { include: ['test/integration/**/*.int.test.ts'], fileParallelism: false, testTimeout: 30_000 },
  }),
);
