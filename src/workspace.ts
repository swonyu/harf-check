import { CATALOG_LIMITS, CatalogError, compare, parseCatalog, validatePair, type Catalog } from './catalog.ts'
import { english, arabic } from './example.ts'

export type Workspace = {
  source: Catalog
  target: Catalog
  from: string
  to: string
  sample: boolean
}

export const sample: Workspace = {
  source: english, target: arabic, from: 'en.json', to: 'ar.json', sample: true,
}

export function openPair(en: string, ar: string, from: string, to: string): Workspace {
  const source = parseCatalog(en)
  const target = parseCatalog(ar)
  validatePair(source, target)
  if (!compare(source, target).length) throw new NoSourceError()
  return { source, target, from: from || 'en.json', to: to || 'ar.json', sample: false }
}

export class NoSourceError extends Error {}

export function output(target: Catalog): string {
  // A pretty-printed file close to the limit should still be re-importable.
  const pretty = JSON.stringify(target, null, 2) + '\n'
  if (new TextEncoder().encode(pretty).length <= CATALOG_LIMITS.bytes) return pretty
  const compact = JSON.stringify(target)
  if (new TextEncoder().encode(compact).length > CATALOG_LIMITS.bytes) throw new CatalogError('too_large')
  return compact
}

export function exportName(name: string): string {
  const base = name.replace(/\.json$/i, '').replace(/[^\p{L}\p{N}_.-]/gu, '_')
    .replace(/^\.+/, '').slice(0, 80).replace(/(?:\.reviewed)+$/i, '')
  return (base || 'ar') + '.reviewed.json'
}

export async function readFile(file: File) {
  if (file.size > CATALOG_LIMITS.bytes) throw new CatalogError('too_large')
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}

export function download(name: string, text: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
