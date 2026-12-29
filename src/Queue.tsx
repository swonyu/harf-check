import { useEffect, useRef, useState } from 'react'
import { CircleAlert, Braces, Check, CircleDashed, Copy, FileQuestionMark, ListFilter, Pencil, Search, X } from 'lucide-react'
import type { Issue, Row } from './catalog.ts'
import { useNumber, useWords } from './words'

export type Filter = Issue | 'all' | 'review'
const icons = { controls: CircleAlert, tokens: Braces, missing: FileQuestionMark, untranslated: Copy, empty: CircleDashed, ok: Check }
const types = ['review', 'tokens', 'missing', 'untranslated', 'empty', 'controls', 'ok'] as const

export function issueName(row: Pick<Row, 'issue' | 'missing' | 'extra'>, t: ReturnType<typeof useWords>) {
  if (row.issue === 'tokens') {
    if (!row.extra.length) return t.shortToken
    if (!row.missing.length) return t.extraToken
  }
  return t.issue[row.issue]
}

type Props = {
  rows: Row[]; selected?: Row; count: number; issues: number; drafts: Map<string, string>
  query: string; filter: Filter; select: (row: Row) => void; search: (text: string) => void
  setFilter: (filter: Filter) => void; reset: () => void
}

export function Queue({ rows, selected, count, issues, drafts, query, filter, select, search, setFilter, reset }: Props) {
  const t = useWords()
  const n = useNumber()
  const [limit, setLimit] = useState(80)
  const active = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const index = selected ? rows.indexOf(selected) : -1
  const showing = Math.max(limit, index + 1)
  useEffect(() => {
    const item = active.current, panel = list.current
    if (!item || !panel) return
    const start = item.getBoundingClientRect().top - panel.getBoundingClientRect().top
    const end = start + item.offsetHeight - panel.clientHeight
    if (start < 0) panel.scrollTop += start
    else if (end > 0) panel.scrollTop += end
  }, [selected?.id, query, filter])
  useEffect(() => { setLimit(80) }, [query, filter])

  const special = filter !== 'review' && filter !== 'all'
  return <div className="queue">
    <div className="queue-tools">
      <div className="segments">
        <button aria-pressed={filter === 'review'} onClick={() => setFilter('review')}>
          {t.review}<span>{n(issues)}</span>
        </button>
        <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          {t.all}<span>{n(count)}</span>
        </button>
      </div>
      <div className="query-bar">
        <div className="search">
          <Search />
          <input ref={input} type="text" spellCheck={false} placeholder={t.search} aria-label={t.search} autoComplete="off"
            dir="auto" value={query} onChange={e => search(e.target.value)} />
          {query && <button className="icon" aria-label={t.clear} onClick={() => { search(''); input.current?.focus() }}><X /></button>}
        </div>
        <div className={'select-filter' + (special ? ' special' : '')} title={t.filters}>
          <ListFilter />
          <select aria-label={t.filters} value={filter} onChange={e => setFilter(e.target.value as Filter)}>
            <option value="all">{t.all}</option>
            {types.map(type => <option key={type} value={type}>{type === 'review' ? t.allTypes : t.issue[type]}</option>)}
          </select>
        </div>
      </div>
      {special && <button className="clear-filter" onClick={() => setFilter('all')}>{t.issue[filter]}<X /></button>}
    </div>
    <div className="queue-scroll" ref={list}>
      <ul aria-label={t.keys}>
        {rows.slice(0, showing).map(row => {
          const Icon = icons[row.issue]
          const current = selected?.id === row.id
          return <li key={row.id}>
            <button className={'queue-row ' + row.issue} aria-current={current ? 'true' : undefined}
              ref={current ? active : undefined} onClick={() => select(row)}>
              <span className="issue-icon"><Icon /></span>
              <span className="row-info">
                <bdi dir="ltr" className="mono" title={row.key}>{row.key}</bdi>
                <span>{issueName(row, t)}</span>
              </span>
              {drafts.has(row.id) && <span className="pencil" aria-label={t.draft} role="img" title={t.draft}><Pencil /></span>}
            </button>
          </li>
        })}
      </ul>
      {rows.length > showing && <button className="quiet load-more" onClick={() => setLimit(showing + 80)}>{t.more}</button>}
      {!rows.length && <div className="queue-empty">
        {issues || query || special ? t.none : t.resolved}
        <button className="link" onClick={reset}>{query || special ? t.reset : t.viewAll}</button>
      </div>}
    </div>
    <div className="progress">
      <div><span>{t.checks}</span><strong><bdi>{n(count - issues)} / {n(count)}</bdi></strong></div>
      <progress aria-label={t.checks} max={count} value={count - issues} />
    </div>
  </div>
}
