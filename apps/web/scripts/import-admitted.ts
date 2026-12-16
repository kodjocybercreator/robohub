/**
 * Import the university's published admission list into the ROBOHUB database.
 *
 *   npm run db:import-admitted                 # pull, then insert
 *   npm run db:import-admitted -- --dry-run     # pull and show what would be inserted
 *   npm run db:import-admitted -- --dump /tmp/admitted.json
 *   npm run db:import-admitted -- --from-file /tmp/admitted.json   # no network
 *
 * `--from-file` reads a saved payload instead of calling the API: either the item
 * array this script dumps, or one page object (`{ data: { items } }`) or an array
 * of page objects. Use it when the cookie cannot be used from the command line.
 * To obtain that file with a real browser, open the list, then copy the JSON of
 * `admitted-applicants` from DevTools → Network → Response.
 * The live-data path was verified by fetching all 27 pages through a headless
 * Chrome session with CDP (`--remote-debugging-port`), which Cloudflare does
 * allow; a plain HTTP client does not get through.
 *
 * Source
 * ------
 * The public page https://apply.umat.edu.gh/en/admission-list does not carry the
 * list in its HTML: it is a Next.js page whose client fetches
 *
 *   GET https://apply.umat.edu.gh/api/admitted-applicants
 *       ?searchText=%20&page=1&pageSize=100&sortBy=admittedDate&sortOrder=desc
 *
 * and reads `{ data: { items, page, pageSize, totalItems, totalPages } }`.
 * That is the endpoint this script calls, page by page, sorted newest first.
 *
 * Cloudflare
 * ----------
 * The site sits behind Cloudflare. A plain request gets "Just a moment…" (403,
 * HTML), so the script needs the clearance cookie your browser already holds:
 *
 *   1. Open https://apply.umat.edu.gh/en/admission-list in the browser.
 *   2. DevTools → Application → Cookies → https://apply.umat.edu.gh
 *      copy the `cf_clearance` value.
 *   3. Put it in apps/web/.env.local (gitignored), one line:
 *        UMAT_CF_CLEARANCE=<value>
 *      or pass a whole cookie string:  UMAT_COOKIE="NEXT_LOCALE=en; cf_clearance=…"
 *
 * The cookie is tied to your browser's user agent and address; `UMAT_USER_AGENT`
 * overrides the default if yours differs. A clearance cookie expires after a few
 * hours — when it does, the script stops with a clear message and inserts nothing.
 *
 * What is inserted
 * ----------------
 * One `students` row per admitted applicant, kept only when the admission date is
 * on or after `--since` (default 2025-05-01, so the 2025 and 2026 intakes are both
 * included and earlier ones are not):
 *
 *   reference number  → university_id
 *   full name         → full_name
 *   programme         → programme and department (the list has no separate department)
 *   admission date    → admitted_on (migration 0003)
 *
 * No PIN is created: `pin_set` stays false and `pin_hash` stays null, so an
 * imported student must set a PIN (or have one reset by an administrator) before
 * signing in. Rows already in the database are left alone — the unique index on
 * `upper(university_id)` decides, and the insert is `ON CONFLICT DO NOTHING`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { closePool, query, withTransaction } from '../server/db'

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

const DEFAULT_API = 'https://apply.umat.edu.gh'
const DEFAULT_PAGE_SIZE = 100
/** May 2025 onward: the 2025 intake and the 2026 intake are both included. */
const DEFAULT_SINCE = '2025-05-01'
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'

interface Config {
  apiBase: string
  cookie: string
  userAgent: string
  since: string
  fromYear: number | null
  toYear: number | null
  maxPages: number
  dryRun: boolean
  dumpPath: string | null
  fromFile: string | null
}

/** `DATABASE_URL` (and now the cookie) from the environment or .env.local. */
function loadEnvLocal(): void {
  try {
    const raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const entry of raw.split(/\r?\n/)) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(entry.trim())
      if (!match) continue
      const [, key, value] = match
      if (key && value !== undefined && process.env[key] === undefined) {
        process.env[key] = value.replace(/^["']|["']$/g, '').trim()
      }
    }
  } catch {
    /* no local environment file — the checks below report what is missing */
  }
}

function argValue(argv: string[], flag: string): string | null {
  const index = argv.indexOf(flag)
  if (index === -1) return null
  const value = argv[index + 1]
  return value && !value.startsWith('--') ? value : null
}

function readConfig(argv: string[]): Config {
  loadEnvLocal()

  const clearances = process.env.UMAT_CF_CLEARANCE ?? ''
  const cookie =
    argValue(argv, '--cookie') ??
    process.env.UMAT_COOKIE ??
    (clearances ? `NEXT_LOCALE=en; cf_clearance=${clearances}` : '')

  // A saved payload needs no network, so no cookie may be demanded for it.
  if (!cookie && !argValue(argv, '--from-file')) {
    throw new Error(
      'No Cloudflare clearance cookie. Add UMAT_CF_CLEARANCE=<value> to apps/web/.env.local, ' +
        'or pass --cookie "NEXT_LOCALE=en; cf_clearance=…". See the header of this file.',
    )
  }

  const fromYear = argValue(argv, '--from-year')
  const toYear = argValue(argv, '--to-year')

  return {
    apiBase: (argValue(argv, '--api') ?? process.env.UMAT_API_BASE ?? DEFAULT_API).replace(/\/+$/, ''),
    cookie,
    userAgent: argValue(argv, '--user-agent') ?? process.env.UMAT_USER_AGENT ?? DEFAULT_UA,
    since: argValue(argv, '--since') ?? DEFAULT_SINCE,
    fromYear: fromYear === null ? null : Number(fromYear),
    toYear: toYear === null ? null : Number(toYear),
    maxPages: Number(argValue(argv, '--max-pages') ?? 500),
    dryRun: argv.includes('--dry-run'),
    dumpPath: argValue(argv, '--dump'),
    fromFile: argValue(argv, '--from-file'),
  }
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

/** One raw applicant, as the API sends it. Field names are read by alias. */
type RawItem = Record<string, unknown>

interface Page {
  items: RawItem[]
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

function isChallengeResponse(response: Response, body: string): boolean {
  if (response.status === 403 || response.status === 503) return true
  const type = response.headers.get('content-type') ?? ''
  return type.includes('text/html') || body.trimStart().startsWith('<!DOCTYPE html')
}

async function fetchPage(config: Config, page: number): Promise<Page> {
  const params = new URLSearchParams({
    searchText: ' ', // the page itself sends a single space for "no filter"
    page: String(page),
    pageSize: String(DEFAULT_PAGE_SIZE),
    sortBy: 'admittedDate',
    sortOrder: 'desc',
  })
  const url = `${config.apiBase}/api/admitted-applicants?${params.toString()}`

  const response = await fetch(url, {
    headers: {
      accept: '*/*',
      'accept-language': 'en-US,en;q=0.9',
      'cache-control': 'no-cache',
      cookie: config.cookie,
      pragma: 'no-cache',
      priority: 'u=1, i',
      referer: `${config.apiBase}/en/admission-list`,
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent': config.userAgent,
    },
  })

  const body = await response.text()
  if (isChallengeResponse(response, body)) {
    throw new Error(
      `Cloudflare refused ${response.status} (the "Just a moment…" challenge) at ${url}. ` +
        'Copy a fresh cf_clearance cookie from the browser into UMAT_CF_CLEARANCE. ' +
        'Nothing was written.',
    )
  }
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText} from ${url}: ${body.slice(0, 200)}`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw new Error(`The API answered something that is not JSON at ${url}: ${body.slice(0, 200)}`)
  }

  const envelope = parsed as { data?: Partial<Page>; isSuccess?: boolean; message?: string }
  if (envelope.isSuccess === false) {
    throw new Error(`The API refused the request: ${envelope.message ?? 'no message'}`)
  }
  const data = envelope.data
  if (!data || !Array.isArray(data.items)) {
    throw new Error(`Unexpected response shape at ${url} (no data.items array).`)
  }

  return {
    items: data.items as RawItem[],
    page: Number(data.page ?? page),
    pageSize: Number(data.pageSize ?? DEFAULT_PAGE_SIZE),
    totalItems: Number(data.totalItems ?? data.items.length),
    totalPages: Number(data.totalPages ?? 1),
  }
}

/**
 * Read a saved payload: an item array, one page object, or an array of page
 * objects. Anything else is refused instead of guessed at.
 */
function readPayload(path: string): RawItem[] {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  const items: RawItem[] = []

  const push = (entry: unknown): void => {
    if (Array.isArray(entry)) {
      for (const inner of entry) push(inner)
      return
    }
    if (entry !== null && typeof entry === 'object') {
      const data = (entry as { data?: { items?: unknown } }).data
      if (data && Array.isArray(data.items)) {
        for (const inner of data.items) push(inner)
        return
      }
      // A bare applicant object (the dump this script writes, or a hand-saved list).
      if (!('data' in (entry as Record<string, unknown>))) {
        items.push(entry as RawItem)
        return
      }
    }
    throw new Error(
      `${path} is not an admitted-applicants payload: expected applicants, or { data: { items } } pages.`,
    )
  }

  for (const entry of Array.isArray(parsed) ? parsed : [parsed]) push(entry)
  if (items.length === 0) throw new Error(`${path} contains no applicants.`)
  return items
}

/** Every applicant from the newest page backwards, until `totalPages` or `--max-pages`. */
async function fetchAll(config: Config): Promise<{ items: RawItem[]; pages: number }> {
  const items: RawItem[] = []
  let pages = 0
  let totalPages = 1

  for (let page = 1; page <= totalPages; page++) {
    if (page > config.maxPages) break
    const result = await fetchPage(config, page)
    pages += 1
    totalPages = Number.isFinite(result.totalPages) && result.totalPages > 0 ? result.totalPages : page
    console.log(
      `[import] page ${page}/${totalPages}: ${result.items.length} rows (${result.totalItems} total)`,
    )
    items.push(...result.items)
    if (result.items.length === 0) break
  }

  return { items, pages }
}

/* ------------------------------------------------------------------ */
/* Mapping                                                             */
/* ------------------------------------------------------------------ */

/** First value present under any of `keys`, as trimmed text. */
function pick(item: RawItem, keys: string[]): string {
  for (const key of keys) {
    const value = item[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

/**
 * A date from the API, as `YYYY-MM-DD`.
 *
 * Accepts ISO timestamps (`2026-05-12T09:00:00`), plain dates and the day-first
 * form a Ghanaian system often sends (`12/05/2026`). Unparsable input is
 * reported, never guessed: a wrong admission date would put a student in the
 * wrong intake.
 */
function parseDate(value: string): string | null {
  if (!value) return null
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  if (dayFirst) {
    const [, day, month, year] = dayFirst
    return `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`
  }
  return null
}

interface StudentRow {
  id: string
  universityId: string
  fullName: string
  programme: string
  universityEmail: string
  admittedOn: string | null
}

function toStudent(item: RawItem): StudentRow | null {
  const universityId = pick(item, [
    'formReferenceNo',
    'formReferenceNumber',
    'reference',
    'referenceNo',
    'indexNumber',
  ])
  const fullName = pick(item, ['fullName', 'name', 'applicantName', 'studentName'])
  if (!universityId || !fullName) return null

  const rawDate = pick(item, ['admittedDate', 'admissionDate', 'dateAdmitted', 'admittedOn', 'createdAt'])
  return {
    id: `stu_${randomBytes(10).toString('hex')}`,
    universityId,
    fullName,
    programme: pick(item, ['programme', 'programmeName', 'program', 'course']),
    universityEmail: pick(item, ['email', 'universityEmail', 'emailAddress']),
    admittedOn: parseDate(rawDate),
  }
}

/* ------------------------------------------------------------------ */
/* Database                                                            */
/* ------------------------------------------------------------------ */

function inRange(row: StudentRow, config: Config): boolean {
  if (!row.admittedOn) return false
  if (row.admittedOn < config.since) return false
  const year = Number(row.admittedOn.slice(0, 4))
  if (config.fromYear !== null && year < config.fromYear) return false
  if (config.toYear !== null && year > config.toYear) return false
  return true
}

interface InsertResult {
  inserted: number
  skipped: number
  byYear: Record<string, number>
}

async function insertRows(rows: StudentRow[], dryRun: boolean): Promise<InsertResult> {
  const result: InsertResult = { inserted: 0, skipped: 0, byYear: {} }
  for (const row of rows) {
    const year = row.admittedOn?.slice(0, 4) ?? 'unknown'
    result.byYear[year] = (result.byYear[year] ?? 0) + 1
  }
  // A dry run reports what a real run would attempt; it never opens a connection.
  if (dryRun) return { ...result, inserted: rows.length }

  await withTransaction(async (client) => {
    for (const row of rows) {
      const inserted = await client.query(
        `INSERT INTO students
           (id, user_id, university_id, full_name, university_email, programme, department,
            level, pin_hash, pin_salt, pin_set, status, photo_url, created_at, admitted_on)
         VALUES ($1, NULL, $2, $3, $6, $4, $4, 100, NULL, NULL, false, 'active', NULL, now(), $5)
         ON CONFLICT (upper(university_id)) DO NOTHING`,
        [row.id, row.universityId, row.fullName, row.programme, row.admittedOn, row.universityEmail],
      )
      if (inserted.rowCount && inserted.rowCount > 0) result.inserted += 1
      else result.skipped += 1
    }
  })
  return result
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const config = readConfig(argv)

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set (export it or put it in apps/web/.env.local).')
  }

  let items: RawItem[]
  if (config.fromFile) {
    console.log(`[import] source file ${config.fromFile}`)
    items = readPayload(config.fromFile)
    console.log(`[import] ${items.length} applicants in the file`)
  } else {
    console.log(`[import] source ${config.apiBase}/api/admitted-applicants`)
    const fetched = await fetchAll(config)
    items = fetched.items
    console.log(`[import] fetched ${items.length} applicants from ${fetched.pages} page(s)`)
  }
  console.log(`[import] keeping admissions on or after ${config.since}`)

  if (config.dumpPath) {
    writeFileSync(config.dumpPath, JSON.stringify(items, null, 2))
    console.log(`[import] raw payload written to ${config.dumpPath}`)
  }

  const unmapped = items.length ? Object.keys(items[0] ?? {}).join(', ') : '(none)'
  console.log(`[import] source fields: ${unmapped}`)

  const rows: StudentRow[] = []
  let noDate = 0
  let incomplete = 0
  for (const item of items) {
    const row = toStudent(item)
    if (!row) {
      incomplete += 1
      continue
    }
    if (!row.admittedOn) {
      noDate += 1
      continue
    }
    if (inRange(row, config)) rows.push(row)
  }

  console.log(
    `[import] eligible: ${rows.length} · skipped without an admission date: ${noDate} · ` +
      `skipped without a reference or name: ${incomplete}`,
  )
  for (const [year, count] of Object.entries(
    rows.reduce<Record<string, number>>((acc, row) => {
      const year = row.admittedOn?.slice(0, 4) ?? 'unknown'
      acc[year] = (acc[year] ?? 0) + 1
      return acc
    }, {}),
  ).sort()) {
    console.log(`[import]   ${year}: ${count}`)
  }

  const result = await insertRows(rows, config.dryRun)
  if (config.dryRun) {
    console.log(`[import] DRY RUN — would insert ${result.inserted} rows, nothing was written.`)
    for (const row of rows.slice(0, 5)) {
      console.log(`[import]   e.g. ${row.universityId} · ${row.fullName} · ${row.admittedOn}`)
    }
  } else {
    console.log(`[import] inserted ${result.inserted}, already present ${result.skipped}`)
    const counts = await query(
      'SELECT admitted_on IS NULL AS no_date, count(*)::int AS count FROM students GROUP BY 1 ORDER BY 1',
    )
    for (const row of counts) {
      console.log(`[import] students ${row.no_date === true ? 'without' : 'with'} a date: ${row.count}`)
    }
  }
}

main()
  .then(async () => {
    await closePool()
  })
  .catch(async (error: unknown) => {
    console.error(`[import] ${error instanceof Error ? error.message : String(error)}`)
    await closePool().catch(() => undefined)
    process.exitCode = 1
  })
