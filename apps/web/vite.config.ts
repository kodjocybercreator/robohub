import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'

/**
 * Ship the repository's `docs/` markdown with the app.
 *
 * In-app links such as "See docs/BIOMETRICS.md" must open the real file —
 * routing them through the SPA would fall through to the 404 catch-all.
 * In development the file is streamed from the repo; in a production build
 * it is copied into `dist/docs/`, where any static host serves it before
 * the SPA fallback.
 */
const DOCS = ['BIOMETRICS.md', 'BACKEND-DEFERRAL.md']
const REPO_DOCS = fileURLToPath(new URL('../../docs', import.meta.url))

function docsPlugin(): Plugin {
  const safeDoc = (name: string) => (/^[\w.-]+\.md$/.test(name) && DOCS.includes(name) ? name : null)

  return {
    name: 'robohub-docs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        const match = /^\/docs\/([^/]+)$/.exec(path)
        const name = match ? safeDoc(match[1]) : null
        if (!name) return next()
        const file = resolve(REPO_DOCS, name)
        if (!existsSync(file)) return next()
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.end(readFileSync(file, 'utf8'))
      })
    },
    closeBundle() {
      const out = resolve(fileURLToPath(new URL('./dist/docs', import.meta.url)))
      mkdirSync(out, { recursive: true })
      for (const name of DOCS) {
        const file = resolve(REPO_DOCS, name)
        if (existsSync(file)) copyFileSync(file, resolve(out, name))
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), docsPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    /*
     * Send `/api/*` to the backend instead of the SPA. On a developer machine
     * that is the local server from `npm run api:dev`; under `docker compose`
     * `API_PROXY_TARGET=http://api:8787` points at the API container. Same
     * origin, so the session cookie works without CORS.
     */
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  test: {
    /*
     * The `server/__tests__` suites all talk to ONE Neon database. With vitest's default
     * parallel workers (7+) the connection cap was reached twice in a row —
     * transient "connection terminated / timeout" failures on unrelated files.
     * Test files therefore run sequentially, and the timeouts are raised to
     * absorb a cold compute start; assertions are untouched.
     */
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  build: {
    // The only chunks above Vite's default 500 kB ceiling are deliberate
    // on-demand loads: FaceScanner (~1.3 MB face-api.js, fetched when the face
    // step actually renders) and the exceljs/jsPDF export stack (fetched on the
    // first PDF/Excel click — CSV needs no library). The entry chunk stays
    // ~312 kB, so raising the limit here documents that choice instead of
    // hiding new eager weight.
    chunkSizeWarningLimit: 1400,
  },
})
