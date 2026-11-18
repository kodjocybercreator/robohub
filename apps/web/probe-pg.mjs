/**
 * Quick Postgres connectivity probe.
 *
 * Usage:
 *   $env:DATABASE_URL = 'postgresql://…'   # never hard-code a connection string
 *   node probe-pg.mjs
 */
const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const { default: pg } = await import('pg')
const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } })
try {
  const started = Date.now()
  const res = await pool.query('SELECT 1 AS ok, now() AS at')
  console.log('OK', res.rows[0], `${Date.now() - started}ms`)
} catch (error) {
  console.error('FAILED', error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
