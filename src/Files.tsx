import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, FileJson, FlaskConical, FolderOpen, ShieldCheck } from 'lucide-react'
import { CatalogError, type Catalog } from './catalog.ts'
import { download, exportName, NoSourceError, openPair, output, readFile, sample, type Workspace } from './workspace.ts'
import { useWords, useNumber } from './words'
import { Modal } from './Modal'

type Side = 'source' | 'target'
type Input = { name: string; text: string; busy?: boolean; error?: string }
const empty = { name: '', text: '' }

function FileInput({ side, value, change, chooseFile }: {
  side: Side; value: Input; change: (field: Input) => void; chooseFile: (file: File) => void
}) {
  const t = useWords()
  const input = useRef<HTMLInputElement>(null)
  const source = side === 'source'
  const title = source ? t.sourceLabel : t.target
  return (
    <div className="file-input">
      <div className="file-title">
        <label htmlFor={side}>{title}</label>
        <button className="link" disabled={value.busy} onClick={() => input.current?.click()}>
          <FolderOpen />{t.browse}
        </button>
        <input hidden ref={input} aria-label={title} type="file" accept=".json,application/json" onChange={e => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) chooseFile(file)
        }} />
      </div>
      <textarea id={side} dir="ltr" spellCheck={false} autoComplete="off" disabled={value.busy}
        className="code" placeholder={source ? '{"cart": {"title": "Cart"}}' : '{"cart": {"title": "السلة"}}'}
        value={value.text} onChange={e => change({ name: '', text: e.target.value })} />
      {value.error ? <span role="alert" className="error">{value.error}</span> :
        <span className="muted">{value.busy ? t.loading : value.name ? <bdi>{value.name}</bdi> : t.paste}</span>}
    </div>
  )
}

export function ImportDialog({ close, replace, dirty }: {
  close: () => void; replace: (workspace: Workspace) => void; dirty: boolean
}) {
  const t = useWords()
  const [source, setSource] = useState<Input>(empty)
  const [target, setTarget] = useState<Input>(empty)
  const [error, setError] = useState('')
  type Confirmation = { kind: 'close' } | { kind: 'sample' } |
    { kind: 'workspace'; workspace: Workspace } | { kind: 'file'; side: Side; file: File }
  const [confirm, setConfirm] = useState<Confirmation | null>(null)
  const busy = source.busy || target.busy
  const hasInput = !!(source.text.length || target.text.length)
  useEffect(() => {
    if (!hasInput && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasInput, busy])
  const update = (side: Side, value: Input) => {
    if (side === 'source') setSource(value)
    else setTarget(value)
    setError('')
  }
  const loadFile = async (side: Side, file: File) => {
    const previous = side === 'source' ? source : target
    update(side, { ...previous, busy: true, error: undefined })
    try {
      const text = await readFile(file)
      update(side, { name: file.name, text })
    } catch (error) {
      update(side, { ...previous, busy: false, error: error instanceof CatalogError ? t.errors[error.code] : t.readErr })
    }
  }
  const chooseFile = (side: Side, file: File) => {
    if ((side === 'source' ? source : target).text.length) setConfirm({ kind: 'file', side, file })
    else void loadFile(side, file)
  }
  const requestClose = () => {
    if (confirm) setConfirm(null)
    else if (hasInput || busy) setConfirm({ kind: 'close' })
    else close()
  }
  const choose = (workspace: Workspace) => dirty ? setConfirm({ kind: 'workspace', workspace }) : replace(workspace)
  const accept = () => {
    if (!confirm) return
    if (confirm.kind === 'close') close()
    else if (confirm.kind === 'file') {
      setConfirm(null)
      void loadFile(confirm.side, confirm.file)
    } else if (confirm.kind === 'sample') replace(sample)
    else replace(confirm.workspace)
  }
  const submit = () => {
    try {
      choose(openPair(source.text, target.text, source.name, target.name))
    } catch (error) {
      setError(error instanceof NoSourceError ? t.noSource :
        error instanceof CatalogError ? t.errors[error.code] : t.readErr)
    }
  }
  return (
    <Modal title={t.import} close={requestClose} wide>
      {confirm ? <>
        {(confirm.kind === 'close' || confirm.kind === 'file' || confirm.kind === 'sample') && hasInput &&
          <p role="alert" className="warn">{t.discardInput}</p>}
        {(confirm.kind === 'workspace' || (confirm.kind === 'sample' && dirty)) &&
          <p role="alert" className="warn">{t.replace}</p>}
        <div className="actions">
          <button className="outline" onClick={() => setConfirm(null)}>{hasInput ? t.keepInput : t.cancel}</button>
          <button className="primary" onClick={accept}>
            {confirm.kind === 'workspace' ? (confirm.workspace.sample ? t.sampleAction : t.replaceAction) :
              confirm.kind === 'sample' ? (dirty ? t.sampleAction : t.sampleLoad) : t.discardAction}
          </button>
        </div>
      </> : <>
        <p>{t.intro}</p>
        <div className="file-grid">
          <FileInput side="source" value={source} change={value => update('source', value)} chooseFile={file => chooseFile('source', file)} />
          <FileInput side="target" value={target} change={value => update('target', value)} chooseFile={file => chooseFile('target', file)} />
        </div>
        <p className="hint">{t.rules}</p>
        {error && <p role="alert" className="warn">{error}</p>}
        <div className="actions spread">
          <button className="quiet" disabled={busy} onClick={() => hasInput ? setConfirm({ kind: 'sample' }) : choose(sample)}><FlaskConical />{t.sampleLoad}</button>
          <button className="primary" disabled={busy || !source.text.trim() || !target.text.trim()} onClick={submit}>{t.load}</button>
        </div>
      </>}
    </Modal>
  )
}

export function ExportDialog({ close, reviewDraft, target, name, count, remaining, exported }: {
  close: () => void; reviewDraft?: () => void; target: Catalog; name: string
  count: number; remaining: number; exported: () => void
}) {
  const t = useWords()
  const n = useNumber()
  const [status, setStatus] = useState<'copied' | 'clipboardFailed' | 'requested'>()
  const text = output(target)
  const filename = exportName(name)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
      exported()
    } catch { setStatus('clipboardFailed') }
  }
  return (
    <Modal title={t.export} close={close}>
      {reviewDraft ? <>
        <p className="warn">{t.pending}</p>
        <div className="actions"><button className="primary" onClick={reviewDraft}>{t.seeDraft}</button></div>
      </> : <>
        <div className="file-summary">
          <FileJson /><strong><bdi>{filename}</bdi></strong>
        </div>
        <div className="stats">
          <span>{t.compared} <strong>{n(count)}</strong></span>
          <span>{t.review} <strong>{n(remaining)}</strong></span>
        </div>
        <p className={remaining ? 'warn' : ''}>{remaining ? t.caution : t.ready}</p>
        <textarea className="code" aria-label={t.target} dir="ltr" readOnly spellCheck={false} value={text} />
        {status && <p role="status" className={status === 'clipboardFailed' ? 'error' : 'positive'}>{t[status]}</p>}
        <div className="actions spread">
          <button className="outline" onClick={copy}>{status === 'copied' ? <Check /> : <Copy />}{t.copy}</button>
          <button className="primary" onClick={() => { download(filename, text); setStatus('requested') }}>
            <Download />{t.download}
          </button>
        </div>
        {status === 'requested' && <div className="actions">
          <button className="outline" onClick={() => { exported(); close() }}>{t.savedCopy}</button>
        </div>}
      </>}
    </Modal>
  )
}

export function HelpDialog({ close }: { close: () => void }) {
  const t = useWords()
  return <Modal title={t.help} close={close}>
    <p>{t.guide1}</p><p>{t.guide2}</p><p>{t.guide3}</p>
    <p className="privacy"><ShieldCheck />{t.privacy}</p>
  </Modal>
}
