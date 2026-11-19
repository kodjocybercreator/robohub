/**
 * Bundle the API server into ONE ESM file for Vercel.
 *
 * Vercel's `api/` builder transpiles only the files inside `api/`, and Node's
 * ESM loader refuses extensionless relative specifiers — so the entry
 * `api/[...path].ts` cannot import `../server/app` as TypeScript source. This
 * script bundles everything the server reaches (`server/*`, plus the `src/`
 * modules pulled in through the `@/` alias) into `server-dist/app.js`, which
 * the entry imports with an explicit `.js` extension that nft can trace.
 *
 * npm packages stay external so Vercel traces them into the function's own
 * `node_modules`. It also writes `server-dist/app.d.ts` so
 * `tsc -p tsconfig.api.json` can resolve the generated import — which is why
 * `typecheck` and `build` both run this first.
 *
 * Usage:  node scripts/bundle-api.mjs
 */
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const OUT_DIR = 'server-dist'
const src = fileURLToPath(new URL('../src', import.meta.url))

mkdirSync(OUT_DIR, { recursive: true })

await build({
  entryPoints: ['server/app.ts'],
  outfile: `${OUT_DIR}/app.js`,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  // `@/store/db` → `<repo>/apps/web/src/store/db`. The key is exactly `@`, so
  // only specifiers starting with `@/` match; scoped packages such as
  // `@node-rs/argon2` are left alone.
  alias: { '@': src },
  packages: 'external',
  logLevel: 'warning',
})

writeFileSync(
  `${OUT_DIR}/app.d.ts`,
  "import type { Express } from 'express'\n\nexport declare function createApp(): Express\n",
)

console.log('[bundle] server-dist/app.js ready')
