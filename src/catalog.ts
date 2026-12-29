/** Local JSON string catalogs. Paths are arrays so literal dots remain distinct. */
export type Catalog = { [key: string]: string | Catalog }
export type Issue = 'missing' | 'empty' | 'tokens' | 'untranslated' | 'controls' | 'ok'
export type Row = {
  id: string
  path: string[]
  key: string
  source: string
  target: string | undefined
  issue: Issue
  missing: string[]
  extra: string[]
}

export type CatalogErrorCode =
  | 'invalid_json'
  | 'invalid_shape'
  | 'duplicate_key'
  | 'conflict'
  | 'too_large'
  | 'too_deep'
  | 'too_many_rows'

export class CatalogError extends Error {
  readonly code: CatalogErrorCode

  constructor(code: CatalogErrorCode) {
    super(code)
    this.name = 'CatalogError'
    this.code = code
  }
}

// Limits apply to imports and explicit pair validation. Edits remain in memory
// until the caller validates them for export.
export const CATALOG_LIMITS = {
  bytes: 256 * 1024, pairBytes: 512 * 1024, depth: 20, rows: 5000,
  // Row IDs and labels repeat parent names, so bound their total expansion too.
  pathChars: 2_000_000,
} as const

const orders = new WeakMap<Catalog, string[]>()
const own = (object: Catalog, key: string) => Object.prototype.hasOwnProperty.call(object, key)
const makeCatalog = (): Catalog => Object.create(null) as Catalog
const keys = (object: Catalog): string[] => orders.get(object) ?? Object.keys(object)
const byteLength = (text: string): number => new TextEncoder().encode(text).length

// JSON.parse checks syntax. This small reader retains source order and detects
// duplicate names, including differently escaped spellings of the same name.
export function parseCatalog(text: string): Catalog {
  if (text.length > CATALOG_LIMITS.bytes || byteLength(text) > CATALOG_LIMITS.bytes) {
    throw new CatalogError('too_large')
  }

  // Check nesting before calling JSON.parse or recursing on untrusted input.
  let depth = 0
  let quoted = false
  let escaped = false
  for (const char of text) {
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
    } else if (char === '"') quoted = true
    else if (char === '{' || char === '[') {
      if (++depth > CATALOG_LIMITS.depth) throw new CatalogError('too_deep')
    } else if (char === '}' || char === ']') depth--
  }

  try {
    JSON.parse(text)
  } catch {
    throw new CatalogError('invalid_json')
  }

  let cursor = 0
  let rows = 0
  let pathChars = 0
  const whitespace = () => { while (/\s/.test(text[cursor] ?? '') && cursor < text.length) cursor++ }
  const readString = (): string => {
    const start = cursor++
    while (cursor < text.length) {
      const char = text[cursor++]
      if (char === '\\') cursor++
      else if (char === '"') return JSON.parse(text.slice(start, cursor)) as string
    }
    throw new CatalogError('invalid_json')
  }
  const readObject = (parentChars = 0): Catalog => {
    if (text[cursor++] !== '{') throw new CatalogError('invalid_shape')
    const result = makeCatalog()
    const order: string[] = []
    orders.set(result, order)
    whitespace()
    if (text[cursor] === '}') { cursor++; return result }
    while (cursor < text.length) {
      const key = readString()
      if (own(result, key)) throw new CatalogError('duplicate_key')
      const pathLength = parentChars + JSON.stringify(key).length + 1
      order.push(key)
      whitespace()
      cursor++ // colon, already checked by JSON.parse
      whitespace()
      if (text[cursor] === '{') result[key] = readObject(pathLength)
      else if (text[cursor] === '"') {
        result[key] = readString()
        if (++rows > CATALOG_LIMITS.rows) throw new CatalogError('too_many_rows')
        pathChars += pathLength
        if (pathChars > CATALOG_LIMITS.pathChars) throw new CatalogError('too_large')
      } else throw new CatalogError('invalid_shape')
      whitespace()
      if (text[cursor++] === '}') return result
      whitespace() // comma, already checked by JSON.parse
    }
    throw new CatalogError('invalid_json')
  }
  whitespace()
  return readObject()
}

/** Supported placeholders are {{name}}, {name}, {0}, %s, %d, %@ and
 * positional printf variants such as %1$s. Doubled percent signs are escapes.
 * This is a lexical check, not a full ICU MessageFormat parser.
 */
const tokenPattern = /%%|%(?:[1-9]\d*\$)?[sd@]|\{\{\s*[A-Za-z_][\w.-]*\s*\}\}|(?<!\{)\{(?:[A-Za-z_][\w.-]*|\d+)\}(?!\})/g

export function tokenMatches(text: string) {
  return Array.from(text.matchAll(tokenPattern), match => ({ token: match[0], index: match.index }))
    .filter(entry => entry.token !== '%%')
}

export function tokens(text: string): string[] {
  return Array.from(text.matchAll(tokenPattern), match => match[0]).filter(token => token !== '%%')
}

function difference(left: string[], right: string[]): string[] {
  const counts = new Map<string, number>()
  for (const token of right) counts.set(token, (counts.get(token) ?? 0) + 1)
  return left.filter(token => {
    const count = counts.get(token) ?? 0
    if (!count) return true
    counts.set(token, count - 1)
    return false
  })
}

export function hasUnsafeControls(text: string) {
  // Keep ordinary line breaks, tabs and directional marks used in Arabic.
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text)
}

export function hasArabicText(text: string) {
  return /(?=\p{Script=Arabic})\p{Letter}/u.test(text.replace(tokenPattern, ''))
}

export function check(source: string, target: string | undefined): Pick<Row, 'issue' | 'missing' | 'extra'> {
  const sourceTokens = tokens(source)
  const targetTokens = tokens(target ?? '')
  const missing = difference(sourceTokens, targetTokens)
  const extra = difference(targetTokens, sourceTokens)
  // Unnumbered printf arguments are positional. Named and explicitly numbered
  // placeholders may move freely, but swapping %s and %d changes their meaning.
  const implicit = (token: string) => /^%[sd@]$/.test(token)
  const sourceImplicit = sourceTokens.filter(implicit)
  const targetImplicit = targetTokens.filter(implicit)
  if (!missing.length && !extra.length) {
    for (let i = 0; i < sourceImplicit.length; i++) {
      if (sourceImplicit[i] !== targetImplicit[i]) {
        missing.push(sourceImplicit[i])
        extra.push(targetImplicit[i])
      }
    }
  }
  let issue: Issue = 'ok'
  if (target === undefined) issue = 'missing'
  else if (!target.trim()) issue = 'empty'
  else if (missing.length || extra.length) issue = 'tokens'
  else if (hasUnsafeControls(target)) issue = 'controls'
  else {
    const prose = source.replace(tokenPattern, '')
    const copied = source.trim() === target.trim() && /\p{L}/u.test(prose)
    if (copied || (/[A-Za-z]/u.test(prose) && !hasArabicText(target))) issue = 'untranslated'
  }
  return { issue, missing, extra }
}

// Bracket notation distinguishes literal dots, quotes and other special names.
function displayPath(path: string[]): string {
  return path.map((part, index) => /^[A-Za-z_$][\w$-]*$/.test(part)
    ? (index ? '.' : '') + part
    : '[' + JSON.stringify(part) + ']').join('')
}

export function compare(source: Catalog, target: Catalog): Row[] {
  const rows: Row[] = []
  const visit = (left: Catalog, right: Catalog | undefined, parent: string[]) => {
    for (const key of keys(left)) {
      const path = [...parent, key]
      const sourceValue = left[key]
      const targetValue = right && own(right, key) ? right[key] : undefined
      if (targetValue !== undefined && typeof sourceValue !== typeof targetValue) throw new CatalogError('conflict')
      if (typeof sourceValue === 'string') {
        const value = targetValue as string | undefined
        rows.push({ id: JSON.stringify(path), path, key: displayPath(path), source: sourceValue, target: value, ...check(sourceValue, value) })
      } else visit(sourceValue, targetValue as Catalog | undefined, path)
    }
  }
  visit(source, target, [])
  return rows
}

export function updateTarget(catalog: Catalog, path: string[], value: string): Catalog {
  if (!path.length) throw new CatalogError('invalid_shape')
  const update = (current: Catalog, index: number): Catalog => {
    const key = path[index]
    const next = own(current, key) ? current[key] : undefined
    const copy = makeCatalog()
    const order = [...keys(current)]
    for (const name of order) copy[name] = current[name]
    if (next === undefined) order.push(key)
    orders.set(copy, order)
    if (index === path.length - 1) {
      if (next !== undefined && typeof next !== 'string') throw new CatalogError('conflict')
      copy[key] = value
    } else {
      if (typeof next === 'string') throw new CatalogError('conflict')
      copy[key] = update(next ?? makeCatalog(), index + 1)
    }
    return copy
  }
  return update(catalog, 0)
}

/** Validate edited catalogs before export or a combined import. */
export function validatePair(source: Catalog, target: Catalog): void {
  const validate = (catalog: Catalog): number => {
    let rows = 0
    let pathChars = 0
    const seen = new Set<Catalog>()
    const walk = (object: Catalog, depth: number, parentChars: number) => {
      if (!object || typeof object !== 'object' || Array.isArray(object) || seen.has(object)) throw new CatalogError('invalid_shape')
      if (depth > CATALOG_LIMITS.depth) throw new CatalogError('too_deep')
      seen.add(object)
      for (const [key, value] of Object.entries(object)) {
        const pathLength = parentChars + JSON.stringify(key).length + 1
        if (typeof value === 'string') {
          if (++rows > CATALOG_LIMITS.rows) throw new CatalogError('too_many_rows')
          pathChars += pathLength
          if (pathChars > CATALOG_LIMITS.pathChars) throw new CatalogError('too_large')
        } else if (typeof value === 'object' && value !== null) walk(value, depth + 1, pathLength)
        else throw new CatalogError('invalid_shape')
      }
      seen.delete(object)
    }
    walk(catalog, 1, 0)
    const size = byteLength(JSON.stringify(catalog))
    if (size > CATALOG_LIMITS.bytes) throw new CatalogError('too_large')
    return size
  }
  if (validate(source) + validate(target) > CATALOG_LIMITS.pairBytes) throw new CatalogError('too_large')
  compare(source, target) // Reject object and string conflicts across the pair.
}
