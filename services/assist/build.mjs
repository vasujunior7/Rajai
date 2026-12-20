// Bundles the Lambda into dist/index.js as CommonJS. Shared packages come in as source; zod is
// resolved from this service's own node_modules, never from a shared package's.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Absolute targets: esbuild reads a relative alias target from the folder where the command runs.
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
    '@oddjobs/policy': here('../../packages/policy/src/index.ts'),
    '@oddjobs/contracts': here('../../packages/contracts/src/index.ts'),
    zod: here('./node_modules/zod'),
  },
  // The Lambda Node.js 22 runtime ships the AWS SDK v3.
  external: ['@aws-sdk/*'],
  logLevel: 'info',
});
