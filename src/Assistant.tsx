import { useEffect, useRef, useState } from 'react'
import { ExistingWebAccount, openAndroidApp, installLink, isWallet, walletClient } from './wallet'
import type { AiConnect, ConnectionState } from '@tensorpass/aiconnect'
import { Check, CircleCheck, ExternalLink, FlaskConical, LoaderCircle, Sparkles, Wallet } from 'lucide-react'
import { describeFailure, suggest, withinLimit, type Pair } from './suggestions.ts'
import { exampleSession } from './example.ts'
import { Modal } from './Modal'
import { useWords } from './words'

type Props = {
  close: () => void
  pair?: Pair
  example?: string
  useEdit: (text: string) => void
  onReady: (client: AiConnect) => void
}

export function Assistant({ pair, close, example, useEdit, onReady }: Props) {
  const t = useWords()
  const [wallet, setWallet] = useState<AiConnect>()
  const [state, setState] = useState<ConnectionState>({ status: 'checking' })
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [answer, setAnswer] = useState<{ text: string; example: boolean }>()
  const active = useRef<{ controller: AbortController; local: boolean } | null>(null)
  const [delayed, setDelayed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let unsubscribe = () => {}
    try {
      const client = walletClient()
      onReady(client)
      setWallet(client)
      setState(client.state)
      unsubscribe = client.subscribe(next => {
        // Never leave a previous account's reply active after a transition.
        if (active.current && !active.current.local) {
          active.current.controller.abort()
          active.current = null
          setPending(false)
          setError(t.newSession)
        }
        setAnswer(current => current?.example ? current : undefined)
        setState(next)
      })
    } catch (e) { setError(e instanceof ExistingWebAccount ? t.isolated : t.notAvailable) }
    return () => {
      unsubscribe()
      active.current?.controller.abort()
      active.current = null
    }
  }, [attempt, onReady, t])

  async function connection() {
    setError('')
    setConnecting(true)
    try {
      if (wallet?.state !== state) return
      if (isWallet(state)) await wallet.disconnect()
      else await wallet?.connect()
    } catch { setError(t.refused) }
    finally { setConnecting(false) }
  }

  async function request(local: boolean) {
    if (!pair || active.current) return
    const session = local && example ? exampleSession(example) :
      !local && state.status === 'connected' && isWallet(state) && wallet?.state === state ? state.session : undefined
    if (!session) return
    const task = { controller: new AbortController(), local }
    active.current = task
    setPending(true)
    setError('')
    try {
      const text = await suggest(pair, session, task.controller.signal)
      if (active.current === task) setAnswer({ text, example: local })
    } catch (error) {
      if (active.current === task) setError(t.problems[describeFailure(error)])
    } finally {
      if (active.current === task) {
        active.current = null
        setPending(false)
      }
    }
  }

  const working = state.status === 'connecting' || state.status === 'checking' || state.status === 'signingIn'
  useEffect(() => {
    setDelayed(false)
    if ((!working && !connecting) || error) return
    const timer = setTimeout(() => setDelayed(true), 15_000)
    return () => clearTimeout(timer)
  }, [working, connecting, error])
  const ready = state.status === 'connected' && !state.account
  const other = state.status === 'connected' && state.account
  const failed = state.status === 'error'
  const absent = state.status === 'noWallet'
  const noExtension = absent || other
  const mobile = noExtension && wallet && wallet.walletRoute.kind !== 'install'
  const allowed = pair && withinLimit(pair)
  const title = pair ? t.aiTitle : t.aiSession

  return (
    <Modal title={title} close={close}>
      <div className="ai-label"><Sparkles /><bdi>TensorPass AI Connect</bdi></div>
      {pair && <div className="pair">
        <div><div className="eyebrow">{t.sourceLabel}</div><p lang="en" dir="ltr">{pair.source}</p></div>
        <div><div className="eyebrow">{t.target}</div><p dir="rtl" lang="ar">{pair.target || '—'}</p></div>
      </div>}

      {answer ? <>
        <div className="suggestion">
          <div className="eyebrow">{answer.example ? t.exampleResult : t.aiEdit}</div>
          <p lang="ar" dir="rtl">{answer.text}</p>
          <div className="positive"><CircleCheck />{t.checkResult}</div>
        </div>
        <p className="hint">{answer.example ? t.sampleNote : t.confirm}</p>
        <div className="actions">
          <button className="quiet" onClick={close}>{t.cancel}</button>
          <button className="primary" onClick={() => useEdit(answer.text)}><Check />{t.use}</button>
        </div>
      </> : pending ? <div className="actions spread">
        <div role="status" className="inline"><LoaderCircle className="spin" />{t.asking}</div>
        <button className="outline" onClick={() => active.current?.controller.abort()}>{t.stop}</button>
      </div> : <>
        {error && <p role="alert" className="warn">{error}</p>}
        {delayed && !error && <p role="alert" className="warn">{t.slowWallet}</p>}
        {pair && !allowed && <p className="warn">{t.problems.tooLong}</p>}
        {ready ? <>
          <div className="wallet-row">
            <span className="positive"><CircleCheck />{t.connected} · <bdi>{state.providerName}</bdi></span>
            <button className="link" disabled={connecting} onClick={connection}>{t.disconnect}</button>
          </div>
          <p className="hint">{pair ? t.consent : t.noShare}</p>
          {pair && <div className="actions">
            <button className="primary" disabled={!allowed || connecting} onClick={() => request(false)}>
              <Sparkles />{t.ask}
            </button>
          </div>}
        </> : <>
          {working && !error && !delayed && <p role="status" className="inline">
            <LoaderCircle className="spin" />{state.status === 'checking' ? t.checking : t.connecting}
          </p>}
          {!working && <p className="hint">{other ? t.webAccount : absent ? t.notInstalled : failed
            ? state.reason === 'closed' || state.reason === 'declined' ? t.cancelledConnect : t.refused
            : t.walletIntro}</p>}
          {!wallet && error && <button className="outline" onClick={() => { setError(''); setAttempt(v => v + 1) }}>{t.retry}</button>}
          {mobile && <p className="hint">{t.handover}</p>}
          {wallet && !working && <div className="actions">
            {noExtension && wallet.walletRoute.kind === 'androidApp' && <button className="primary"
              onClick={() => void openAndroidApp(wallet).catch(() => setError(t.refused))}>{t.openApp}</button>}
            {noExtension && <a target="_blank" rel="noopener noreferrer" className="outline" href={installLink(wallet)}>
              {t.walletInstall}<ExternalLink />
            </a>}
            {!absent && <button className="primary" disabled={connecting} onClick={connection}>
              <Wallet />{t.wallet}
            </button>}
          </div>}
        </>}
        {pair && example && allowed && <div className="demo-option">
          <p className="hint">{t.sampleNote}</p>
          <button className="outline" onClick={() => request(true)}><FlaskConical />{t.example}</button>
        </div>}
      </>}
    </Modal>
  )
}
