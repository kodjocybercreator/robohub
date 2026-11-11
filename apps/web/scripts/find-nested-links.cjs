// Finds <Link>/<a> elements that contain a <Button>/<button> child — invalid
// HTML (interactive inside interactive): it doubles the keyboard tab stop and
// confuses screen readers.
//
// Usage:
//   npm run audit:nested-links              # link wrapping button  (forward)
//   REVERSE=1 node scripts/find-nested-links.cjs   # button wrapping link
//
// JSX-aware tokenizer:
//  - attribute values may contain '>' (arrow functions), quotes, braces
//  - JSX nested inside a brace expression (action={<Link>…}) is tokenized
//    recursively so it still counts
//  - TypeScript generics (useRef<HTMLDivElement>(null)) are not JSX
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..', 'src')
const files = []
;(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.tsx')) files.push(p)
  }
})(root)

const OUTER = new Set(process.env.REVERSE ? ['Link', 'a', 'Button', 'button', 'motion.button'] : ['Link', 'a'])
const INNER = new Set(process.env.REVERSE ? ['Link', 'a'] : ['Button', 'button', 'motion.button'])

const isNameStart = (c) => c && /[A-Za-z_$]/.test(c)
const isNameChar = (c) => c && /[A-Za-z0-9_$.:-]/.test(c)

function tokenize(text) {
  const events = [] // {kind, name, pos, selfClosing}
  const n = text.length

  // Scan an opening tag starting at index i ('<'). Emits nested events found
  // inside brace expressions. Returns the index of this tag's closing '>'.
  function scanTag(i) {
    let j = i + 1
    while (j < n && isNameChar(text[j])) j++
    const name = text.slice(i + 1, j)
    let quote = null
    let depth = 0
    let selfClosing = false
    let p = j
    for (; p < n; p++) {
      const ch = text[p]
      if (quote) {
        if (ch === '\\') { p++; continue }
        if (ch === quote) quote = null
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
      if (ch === '{') { depth++; continue }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue }
      if (depth > 0 && ch === '<') {
        const nx = text[p + 1]
        if (isNameStart(nx)) {
          p = scanTag(p) // nested JSX element inside {…}
        } else if (nx === '/') {
          let k = p + 2
          while (k < n && isNameChar(text[k])) k++
          const closeName = text.slice(p + 2, k)
          const gt = text.indexOf('>', k)
          if (gt === -1) return p
          if (closeName) events.push({ kind: 'close', name: closeName, pos: p })
          p = gt
        }
        continue
      }
      if (depth === 0 && ch === '/' && text[p + 1] === '>') { selfClosing = true; p++; break }
      if (depth === 0 && ch === '>') break
      if (p >= n - 1) break
    }
    if (p >= n) p = n - 1

    // TypeScript generic: no attributes and '(' right after '>' → not JSX
    if (!selfClosing && name && !text.slice(j, p).includes('=')) {
      let q = p + 1
      while (q < n && /\s/.test(text[q])) q++
      if (text[q] === '(') return p
    }
    if (name) events.push({ kind: 'open', name, pos: i, selfClosing })
    return p
  }

  let i = 0
  while (i < n) {
    const ch = text[i]
    if (ch !== '<') { i++; continue }
    const nx = text[i + 1]
    if (nx === '>') { i += 2; continue } // fragment <>
    if (nx === '/') {
      // top-level closing tag
      let k = i + 2
      while (k < n && isNameChar(text[k])) k++
      const name = text.slice(i + 2, k)
      const gt = text.indexOf('>', k)
      if (gt === -1) break
      if (name) events.push({ kind: 'close', name, pos: i })
      i = gt + 1
      continue
    }
    if (isNameStart(nx)) {
      const end = scanTag(i)
      i = end + 1
      continue
    }
    i++
  }
  return events
}

function lineOf(text, pos, lineStarts) {
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (lineStarts[mid] <= pos) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}

if (process.env.DEBUG_FILE) {
  const dbgFile = path.join(root, process.env.DEBUG_FILE)
  const dbgText = fs.readFileSync(dbgFile, 'utf8')
  for (const e of tokenize(dbgText)) {
    if (e.name === 'Link' || e.name === 'Button' || e.name === 'a' || e.name === 'button') {
      console.log(`${lineOf(dbgText, e.pos, starts(dbgText))}: ${e.kind} <${e.name}>`)
    }
  }
  process.exit(0)
}
function starts(t) {
  const arr = [0]
  for (let i = 0; i < t.length; i++) if (t[i] === '\n') arr.push(i + 1)
  return arr
}

const findings = []
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8')
  const lineStarts = starts(text)
  const events = tokenize(text)
  const stack = []
  for (const ev of events) {
    if (ev.kind === 'open') {
      const outerOnStack = stack.filter((s) => OUTER.has(s.name))
      if (outerOnStack.length && INNER.has(ev.name)) {
        findings.push({
          file: path.relative(root, file),
          link: outerOnStack[outerOnStack.length - 1],
          linkLine: lineOf(text, outerOnStack[outerOnStack.length - 1].pos, lineStarts),
          btn: ev.name,
          btnLine: lineOf(text, ev.pos, lineStarts),
        })
      }
      if (!ev.selfClosing) stack.push({ name: ev.name, pos: ev.pos })
    } else {
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].name === ev.name) { stack.length = s; break }
      }
    }
  }
}

const seen = new Set()
for (const f of findings) {
  const key = `${f.file}:${f.linkLine}:${f.btnLine}`
  if (seen.has(key)) continue
  seen.add(key)
  console.log(`${f.file}:${f.linkLine} <${f.link.name}> wraps <${f.btn}> at line ${f.btnLine}`)
}
console.log('TOTAL', seen.size, 'in', new Set(findings.map((f) => f.file)).size, 'files')
