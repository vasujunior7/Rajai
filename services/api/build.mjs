// Bundles the Lambda into dist/index.js. Shared packages come in as source; zod is resolved from
// this service's own node_modules, never from a shared package's.
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

await build({
  entryPoints: [here('./src/index.ts')],
  outfile: here('./dist/index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  legalComments: 'none',
  alias: {
    '@oddjobs/contracts': here('../../packages/contracts/src/index.ts'),
    '@oddjobs/policy': here('../../packages/policy/src/index.ts'),
    zod: dirname(require.resolve('zod/package.json')),
  },
  // The AWS SDK is bundled rather than taken from the runtime, so the deployed code runs the
  // same SDK version the tests ran.
  minifyWhitespace: true,
  logLevel: 'info',
});
