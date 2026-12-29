import type { RefObject } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, CircleAlert, FileCheck, List, Plus, SearchX, Sparkles, X } from 'lucide-react'
import { check, tokenMatches, tokens, type Row } from './catalog.ts'
import { useWords, useNumber } from './words'
import { issueName } from './Queue'

export function SourceText({ text }: { text: string }) {
  if (text.length > 8000) return <>{text}</>
  const parts = []
  let start = 0
  for (const { token, index } of tokenMatches(text)) {
    parts.push(text.slice(start, index), <mark key={index}><bdi dir="ltr">{token}</bdi></mark>)
    start = index + token.length
  }
  return <>{parts}{text.slice(start)}</>
}

type Props = {
  row: Row; value: string; changed: boolean; count: number; position: number; error: string
  edit: (value: string) => void; move: (step: number) => void; choose: () => void; save: () => void
  suggest: () => void; discard: () => void; field: RefObject<HTMLTextAreaElement | null>
}

export function Editor({ row, value, changed, count, position, edit, move, choose, save, suggest, discard, field, error }: Props) {
  const t = useWords()
  const n = useNumber()
  const outcome = changed ? check(row.source, value) : row
  const invalid = outcome.issue !== 'ok'
  const hasMismatch = outcome.missing.length > 0 || outcome.extra.length > 0
  const missing = outcome.missing[0]
  const extra = outcome.extra[0]
  const canKeep = outcome.issue === 'untranslated'
  const allowSave = changed && !invalid
  const outOfOrder = hasMismatch && missing && extra && tokens(value).includes(missing) &&
    outcome.missing.every(t => /^%[sd@]$/.test(t)) && outcome.extra.every(t => /^%[sd@]$/.test(t)) &&
    tokens(value).sort().join(' ') === tokens(row.source).sort().join(' ')

  function insert(token: string) {
    const input = field.current!
    const start = document.activeElement === input || input.dataset.visited ? input.selectionStart : value.length
    const end = input.dataset.visited ? input.selectionEnd : start
    const before = value.slice(0, start)
    const after = value.slice(end)
    const left = before && !/\s$/.test(before) ? ' ' : ''
    const right = after && !/^[\s.،!؟?:,؛]/.test(after) ? ' ' : ''
    const next = before + left + token + right
    edit(next + after)
    input.focus()
    requestAnimationFrame(() => input.setSelectionRange(next.length, next.length))
  }

  return <article className="editor" aria-labelledby="key-name">
    <div className="editor-bar">
      <button className="icon menu-button" aria-label={t.find} onClick={choose}><List /></button>
      <h2 id="key-name" tabIndex={-1} className="mono"><bdi dir="ltr">{row.key}</bdi></h2>
      <div className="navigate">
        <bdi>{n(position + 1)} / {n(count)}</bdi>
        <button className="icon" aria-label={t.prev} disabled={position === 0} onClick={() => move(-1)}><ChevronLeft className="direction" /></button>
        <button className="icon" aria-label={t.next} disabled={position === count - 1} onClick={() => move(1)}><ChevronRight className="direction" /></button>
      </div>
    </div>
    <div className="editor-body">
      <div className="source-card">
        <div className="specimen" aria-hidden="true"><span>{'{'}</span><span>{'}'}</span></div>
        <div className="source-label"><span className="locale-chip">EN</span>{t.sourceLabel}</div>
        <p dir="ltr" lang="en">{row.source ? <SourceText text={row.source} /> : '—'}</p>
      </div>
      <div className="translation-head">
        <label htmlFor="translation"><span className="locale-chip">AR</span>{t.target}</label>
        <button className="ai-action" onClick={suggest}><Sparkles />{t.suggest}</button>
      </div>
      <div className="writing">
        <textarea ref={field} id="translation" lang="ar" dir="rtl" value={value} rows={3}
          aria-describedby="validation" spellCheck={false} autoComplete="off"
          onFocus={e => { e.target.dataset.visited = '1' }} placeholder={t.write}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing && allowSave) {
              e.preventDefault()
              save()
            }
          }}
          onChange={e => edit(e.target.value)} />
      </div>
      <div className={'validation ' + (invalid ? 'attention' : 'passed')} id="validation">
        <div role="status" className="diagnosis">
          {invalid ? <CircleAlert /> : <CircleCheck />}
          <span>{outOfOrder ? t.order : invalid ? issueName(outcome, t) : tokens(row.source).length ? t.checked : t.clean}</span>
        </div>
        {canKeep && <p className="hint">{t.same}</p>}
        {outcome.issue === 'controls' && <p className="hint">{t.controls}</p>}
        {!invalid && tokens(value).length > 0 && <div className="matched-tokens">
          {[...new Set(tokens(value))].slice(0, 6).map(token => <bdi dir="ltr" key={token}>{token}</bdi>)}
        </div>}
        {!outOfOrder && hasMismatch && <div className="repairs">
          {extra && <button className="token-control cut" onClick={() => {
            const match = tokenMatches(value).find(part => part.token === extra)
            if (match) edit(value.slice(0, match.index) + value.slice(match.index + extra.length))
            field.current?.focus()
          }}><X />{t.remove}<bdi dir="ltr">{extra}</bdi></button>}
          {missing && <button className="token-control" title={t.placeHere}
            onMouseDown={e => e.preventDefault()} onClick={() => insert(missing)}>
            <Plus />{t.insert}<bdi dir="ltr">{missing}</bdi>
          </button>}
        </div>}
      </div>
      {error && <p role="alert" className="warn">{error}</p>}
    </div>
    <div className="editor-foot">
      {changed ? <button className="quiet" onClick={discard}>{t.revert}</button> : <span />}
      <button className="primary save" disabled={!allowSave && !canKeep} onClick={save}>
        {canKeep ? <><Check />{t.keep}</> : count > 1 ? <>{t.save}<ArrowRight className="direction" /></> : <><Check />{t.lastSave}</>}
      </button>
    </div>
  </article>
}

export function EmptyEditor({ complete, reset, open }: { complete: boolean; reset: () => void; open: () => void }) {
  const t = useWords()
  return <div className="empty-editor">
    <div className="empty-mark">{complete ? <FileCheck /> : <SearchX />}</div>
    <h2 tabIndex={-1}>{complete ? t.resolved : t.none}</h2>
    <p>{complete ? t.finished : t.noMatch}</p>
    <div className="actions">
      <button className="outline" onClick={reset}>{complete ? t.viewAll : t.reset}</button>
      {complete && <button className="primary" onClick={open}>{t.export}</button>}
    </div>
  </div>
}
