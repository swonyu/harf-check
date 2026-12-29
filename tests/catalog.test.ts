import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CATALOG_LIMITS, CatalogError, check, compare, parseCatalog, tokens, updateTarget, validatePair,
} from '../src/catalog.ts'
import type { Catalog, CatalogErrorCode } from '../src/catalog.ts'

function expectCode(action: () => unknown, code: CatalogErrorCode) {
  assert.throws(action, (error: unknown) => error instanceof CatalogError && error.code === code)
}

test('parses strict nested strings and retains source order and literal paths', () => {
  const source = parseCatalog('{"10":"Ten","2":"Two","a.b":"Flat","a":{"b":"Nested"},"slash/key":"Path"}')
  const target = parseCatalog('{"10":"عشرة","a":{"b":"متداخل"},"extra":"إضافي"}')
  const rows = compare(source, target)
  assert.deepEqual(rows.map(row => row.path), [['10'], ['2'], ['a.b'], ['a', 'b'], ['slash/key']])
  assert.equal(rows[2].key, '["a.b"]')
  assert.equal(rows[3].key, 'a.b')
  assert.notEqual(rows[2].id, rows[3].id)
  assert.equal(rows[2].id, JSON.stringify(['a.b']))
  assert.equal(rows[2].issue, 'missing')
  assert.equal(rows[3].target, 'متداخل')
  assert.equal(rows[4].target, undefined)
  assert.equal(rows.length, 5)
})

test('rejects invalid JSON, unsupported values and duplicate decoded keys', () => {
  for (const text of ['{"a": "b",}', '{"a": /* comment */ "b"}', '{"a":']) {
    expectCode(() => parseCatalog(text), 'invalid_json')
  }
  for (const text of ['null', '[]', '"text"', '{"a": 1}', '{"a": null}', '{"a": []}', '{"a": true}']) {
    expectCode(() => parseCatalog(text), 'invalid_shape')
  }
  expectCode(() => parseCatalog('{"a":"one","a":"two"}'), 'duplicate_key')
  expectCode(() => parseCatalog('{"outer":{"a":"one","\\u0061":"two"}}'), 'duplicate_key')
})

test('preserves special keys without changing prototypes', () => {
  const source = parseCatalog('{"__proto__":{"polluted":"Hello"},"constructor":"Name","prototype":"Value"}')
  const target = parseCatalog('{"__proto__":{"polluted":"مرحبًا"},"constructor":"الاسم","extra":"إضافي"}')
  const changed = updateTarget(target, ['__proto__', 'polluted'], 'أهلًا')
  assert.equal(Object.getPrototypeOf(source), null)
  assert.equal(Object.getPrototypeOf(changed), null)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  assert.equal(compare(source, changed)[0].target, 'أهلًا')
  assert.equal(JSON.parse(JSON.stringify(changed)).__proto__.polluted, 'أهلًا')
  assert.equal(compare(source, changed)[2].issue, 'missing')
})

test('checks structural conflicts in either direction, including empty objects', () => {
  const leaf = parseCatalog('{"a":"Hello"}')
  const object = parseCatalog('{"a":{}}')
  expectCode(() => compare(leaf, object), 'conflict')
  expectCode(() => compare(object, leaf), 'conflict')
  expectCode(() => validatePair(leaf, object), 'conflict')
  expectCode(() => updateTarget(leaf, ['a', 'b'], 'text'), 'conflict')
  expectCode(() => updateTarget(object, ['a'], 'text'), 'conflict')
  expectCode(() => updateTarget(leaf, [], 'text'), 'invalid_shape')
})

test('updates immutably and preserves target-only data and literal names', () => {
  const target = parseCatalog('{"other":"إضافي","a":{"b":"قديم"},"a.b":"مسطح"}')
  const changed = updateTarget(target, ['a', 'b'], 'جديد')
  const added = updateTarget(changed, ['new', 'child'], 'جديد')
  assert.equal((target.a as Catalog).b, 'قديم')
  assert.equal((changed.a as Catalog).b, 'جديد')
  assert.equal(changed['a.b'], 'مسطح')
  assert.equal(added.other, 'إضافي')
  assert.equal((added.new as Catalog).child, 'جديد')
  assert.equal(target.new, undefined)
})

test('counts each exact placeholder and ignores percent escapes and ordinary percentages', () => {
  assert.deepEqual(tokens('Hi {{name}} {count} {0} %s %d %1$s %@ 20% %%s'), [
    '{{name}}', '{count}', '{0}', '%s', '%d', '%1$s', '%@',
  ])
  assert.deepEqual(check('{{name}} {{name}} {count} %1$s', '{{name}} {name} %1$s %d'), {
    issue: 'tokens', missing: ['{{name}}', '{count}'], extra: ['{name}', '%d'],
  })
  assert.deepEqual(check('%s %d', '%d %s'), { issue: 'tokens', missing: ['%s', '%d'], extra: ['%d', '%s'] })
  assert.equal(check('%1$s %2$d', '%2$d %1$s').issue, 'ok')
  assert.equal(check('Save 20%', 'احفظ 20%').issue, 'ok')
})

test('distinguishes missing, blank, copied English and token-only content', () => {
  assert.equal(check('Hello {name}', undefined).issue, 'missing')
  assert.equal(check('Hello {name}', '  ').issue, 'empty')
  assert.equal(check('Hello {name}', ' Hello {name} ').issue, 'untranslated')
  assert.equal(check('{{name}}', '{{name}}').issue, 'ok')
  assert.equal(check('{count} 123!', '{count} 123!').issue, 'ok')
  assert.equal(check('مرحبا', 'مرحبا').issue, 'untranslated')
  assert.equal(check('Hello {name}', 'مرحبًا {name}').issue, 'ok')
})

test('enforces import limits in UTF-8 bytes, object depth and leaf count', () => {
  expectCode(() => parseCatalog('{"a":"' + 'أ'.repeat(CATALOG_LIMITS.bytes / 2) + '"}'), 'too_large')
  const nested = (levels: number) => '{"a":'.repeat(levels) + '"value"' + '}'.repeat(levels)
  assert.equal(typeof parseCatalog(nested(CATALOG_LIMITS.depth)), 'object')
  expectCode(() => parseCatalog(nested(CATALOG_LIMITS.depth + 1)), 'too_deep')
  const many = Object.fromEntries(Array.from({ length: CATALOG_LIMITS.rows + 1 }, (_, i) => ['k' + i, 'v']))
  expectCode(() => parseCatalog(JSON.stringify(many)), 'too_many_rows')
  const repeated = { ['x'.repeat(10000)]: Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['k' + i, 'v'])) }
  expectCode(() => parseCatalog(JSON.stringify(repeated)), 'too_large')
  expectCode(() => validatePair(repeated, {}), 'too_large')
})

test('validates edited pairs for export without limiting in-memory edits', () => {
  const source = parseCatalog('{"title":"Hello"}')
  const target = updateTarget(parseCatalog('{}'), ['title'], 'مرحبًا')
  validatePair(source, target)
  const oversized = updateTarget(target, ['title'], 'x'.repeat(CATALOG_LIMITS.bytes))
  expectCode(() => validatePair(source, oversized), 'too_large')
  const cycle: Catalog = {}
  cycle.self = cycle
  expectCode(() => validatePair(source, cycle), 'invalid_shape')
})

test('ordinary wording, token-only values and hidden controls are handled separately', () => {
  assert.equal(check('Hello', 'Goodbye').issue, 'untranslated')
  assert.equal(check('Open {name}', 'Open {name}').issue, 'untranslated')
  assert.equal(check('File', 'ملف PDF').issue, 'ok')
  assert.equal(check('Title', '\u202eعنوان').issue, 'controls')
  assert.equal(check('Hello', 'أهلًا\u2069').issue, 'controls')
  assert.equal(check('Hello', 'أهلًا\u200f').issue, 'ok')
  assert.equal(check('{name} %s', '%s {name}').issue, 'ok')
})
