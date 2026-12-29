import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, CircleHelp, Download, FileJson, FlaskConical, Globe2, ShieldCheck, Undo2, Upload, Wallet } from 'lucide-react'
import { CatalogError, check, compare, updateTarget, validatePair, type Catalog, type Row } from './catalog.ts'
import { Editor, EmptyEditor } from './Editor'
import { examples } from './example.ts'
import { ExportDialog, HelpDialog, ImportDialog } from './Files'
import { Modal } from './Modal'
import { Queue, type Filter } from './Queue'
import { Language, useWords, type Locale } from './words'
import { sample, type Workspace } from './workspace.ts'

import { Assistant } from './Assistant'
import { useConnectionBadge } from './wallet'
import type { AiConnect } from '@tensorpass/aiconnect'

type Screen = 'import' | 'export' | 'help' | 'queue' | 'account' | 'suggest'
type Undo = { target: Catalog; id: string; kept: Set<string> }

function locale(): Locale {
  try { return localStorage.getItem('harf-language') === 'ar' ? 'ar' : 'en' }
  catch { return 'en' }
}

export default function App() {
  const [lang, setLang] = useState(locale)
  function toggle() {
    const next = lang === 'en' ? 'ar' : 'en'
    setLang(next)
    try { localStorage.setItem('harf-language', next) } catch { /* Tab-only language */ }
  }
  return <Language.Provider value={lang}><Review lang={lang} toggle={toggle} /></Language.Provider>
}

function Review({ lang, toggle }: { lang: Locale; toggle: () => void }) {
  const t = useWords()
  const [files, setFiles] = useState<Workspace>(sample)
  const [lastExport, setLastExport] = useState(files.target)
  const [drafts, setDrafts] = useState(new Map<string, string>())
  const [kept, setKept] = useState(new Set<string>())
  const [undo, setUndo] = useState<Undo[]>([])
  const [id, setId] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('review')
  const [screen, setScreen] = useState<Screen>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [client, setClient] = useState<AiConnect>()
  const connected = useConnectionBadge(client)
  const field = useRef<HTMLTextAreaElement>(null)
  const focusAfterUpdate = useRef<'heading' | 'field' | null>(null)
  const dirty = drafts.size > 0 || lastExport !== files.target

  // Move focus during the commit. A later animation frame could take it
  // back from someone who has already started editing the next string.
  useLayoutEffect(() => {
    const destination = focusAfterUpdate.current
    if (!destination) return
    focusAfterUpdate.current = null
    if (destination === 'field') field.current?.focus()
    else document.querySelector<HTMLElement>('#key-name, .empty-editor h2')?.focus({ preventScroll: true })
  })

  useLayoutEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = t.brand + ' · ' + t.title
  }, [t, lang])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2400)
    return () => clearTimeout(timer)
  }, [notice])

  const all = useMemo(() => compare(files.source, files.target).map(item =>
    item.issue === 'untranslated' && kept.has(item.id) ? { ...item, issue: 'ok' as const } : item
  ), [files, kept])
  const issues = useMemo(() => all.filter(row => row.issue !== 'ok').length, [all])
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter(row => {
      const matches = filter === 'all' || (filter === 'review' ? row.issue !== 'ok' : row.issue === filter)
      return matches && (!q || [row.key, row.source, row.target].some(text => text?.toLowerCase().includes(q)))
    })
  }, [all, query, filter])
  const row = rows.find(item => item.id === id) ?? rows[0]
  const position = rows.indexOf(row)
  const draft = row && drafts.get(row.id)
  const value = draft ?? row?.target ?? ''
  const close = useCallback(() => setScreen(undefined), [])

  function clearFilters() {
    setQuery('')
    setFilter('all')
    setError('')
  }

  function select(next: Row) {
    setId(next.id)
    setError('')
    close()
  }

  function edit(text: string) {
    setDrafts(previous => {
      const next = new Map(previous)
      if (text === (row.target ?? '')) next.delete(row.id)
      else next.set(row.id, text)
      return next
    })
    setError('')
  }

  function save() {
    const verdict = check(row.source, value).issue
    const keep = verdict === 'untranslated'
    if (!keep && (verdict !== 'ok' || draft === undefined)) return
    const target = draft === undefined ? files.target : updateTarget(files.target, row.path, draft)
    try {
      validatePair(files.source, target)
    } catch (error) {
      setError(error instanceof CatalogError ? t.errors[error.code] : t.invalidSave)
      return
    }
    setUndo(history => [...history.slice(-19), { target: files.target, id: row.id, kept }])
    const reviewed = new Set(kept)
    if (keep) reviewed.add(row.id)
    else reviewed.delete(row.id)
    setKept(reviewed)
    setFiles({ ...files, target })
    edit(row.target ?? '')
    // When a fix empties a narrow search, continue the review instead of
    // trapping a phone user on a filtered empty screen.
    const removesLastResult = rows.length === 1 &&
      ((filter !== 'all' && filter !== 'ok') || Boolean(query.trim()))
    if (removesLastResult) {
      setQuery('')
      setFilter(filter === 'all' || filter === 'ok' ? 'all' : 'review')
      setId('')
    } else {
      setId((rows[position + 1] ?? rows[0]).id)
    }
    setNotice(keep && draft === undefined ? t.reviewed : t.saved)
    focusAfterUpdate.current = 'heading'
  }

  function revertSave() {
    const last = undo.at(-1)
    if (!last) return
    if (drafts.has(last.id)) {
      clearFilters()
      setId(last.id)
      setNotice(t.pending)
      return
    }
    setUndo(undo.slice(0, -1))
    setFiles({ ...files, target: last.target })
    setKept(last.kept)
    setQuery('')
    setFilter('all')
    setId(last.id)
    setNotice(t.undone)
    setError('')
  }

  function replace(next: Workspace) {
    setDrafts(new Map())
    setKept(new Set())
    setFiles(next)
    setLastExport(next.target)
    setUndo([])
    setId('')
    setQuery('')
    setError('')
    setNotice('')
    setFilter(compare(next.source, next.target).some(item => item.issue !== 'ok') ? 'review' : 'all')
    close()
  }

  function reviewDraft() {
    clearFilters()
    setId(drafts.keys().next().value ?? '')
    close()
    focusAfterUpdate.current = 'field'
  }

  const queueProps = {
    rows, selected: row, count: all.length, issues, drafts, query, filter, select,
    search: (text: string) => { setQuery(text); setError('') },
    setFilter: (next: Filter) => { setFilter(next); setQuery(''); setError('') },
    reset: () => { clearFilters(); close() },
  }

  return <>
    <header className="topbar">
      <div className="shell">
        <div className="brand" dir="ltr"><img src={import.meta.env.BASE_URL + 'harf.svg'} alt="" />Harf Check</div>
        <nav aria-label={t.brand}>
          <button className="language" onClick={toggle} aria-label={t.switchTo + ' · ' + t.language}>
            <Globe2 /><span lang={lang === 'en' ? 'ar' : 'en'}>{t.language}</span>
          </button>
          <span className="divider" />
          <button className="wallet" onClick={() => setScreen('account')}>
            <Wallet /><bdi>{t.connect}</bdi>
            {connected && <span className="online" role="img" aria-label={t.connected} />}
          </button>
        </nav>
      </div>
    </header>
    <main className="shell">
      <div className="intro">
        <div>
          <div className="headline">
            <h1>{t.title}</h1>
            {files.sample && <span className="sample"><FlaskConical />{t.sample}</span>}
          </div>
          <div className="filenames">
            <FileJson /><bdi dir="ltr" title={files.from}>{files.from}</bdi>
            <ArrowRight className="direction" />
            <FileJson /><bdi dir="ltr" title={files.to}>{files.to}</bdi>
          </div>
        </div>
        <div className="actions">
          <button className="outline" onClick={() => setScreen('import')}><Upload />{t.import}</button>
          <button className="primary" onClick={() => setScreen('export')}><Download />{t.export}</button>
        </div>
      </div>
      <div className="workbench">
        {row && <button className="jump" onClick={() => field.current?.focus()}>{t.skip}</button>}
        <aside aria-label={t.keys}><Queue {...queueProps} /></aside>
        {row ? <Editor key={row.id} row={row} count={rows.length} position={position}
          move={step => select(rows[position + step])} choose={() => setScreen('queue')} save={save}
          changed={draft !== undefined} error={error} edit={edit} value={value} field={field}
          suggest={() => setScreen('suggest')} discard={() => edit(row.target ?? '')} /> :
          <EmptyEditor complete={!issues && !query && filter === 'review'} reset={clearFilters}
            open={() => setScreen('export')} />}
      </div>
      <footer>
        <span className="privacy"><ShieldCheck />{t.privacy}</span>
        <div>
          {undo.length > 0 && <button className="quiet" onClick={revertSave}><Undo2 className="direction" />{t.undo}</button>}
          <button className="quiet" onClick={() => setScreen('help')}><CircleHelp />{t.guide}</button>
        </div>
      </footer>
    </main>
    <div role="status" className={'toast' + (notice ? ' shown' : '')}>
      {notice && <><Check />{notice}</>}
    </div>
    {screen === 'queue' && <Modal title={t.find} close={close}><Queue {...queueProps} /></Modal>}
    {screen === 'import' && <ImportDialog close={close} replace={replace} dirty={dirty} />}
    {screen === 'export' && <ExportDialog close={close} name={files.to} count={all.length}
      target={files.target} remaining={issues} reviewDraft={drafts.size ? reviewDraft : undefined}
      exported={() => setLastExport(files.target)} />}
    {screen === 'help' && <HelpDialog close={close} />}
    {(screen === 'suggest' || screen === 'account') &&
      <Assistant onReady={setClient} close={close}
          pair={screen === 'suggest' && row ? { source: row.source, target: value } : undefined}
          example={files.sample && screen === 'suggest' && row ? examples.get(row.key) : undefined}
          useEdit={text => { edit(text); close(); focusAfterUpdate.current = 'field' }} />}
  </>
}
