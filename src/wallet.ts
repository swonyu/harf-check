import { AiConnect, type ConnectionState } from '@tensorpass/aiconnect'
import { useEffect, useState } from 'react'

export class ExistingWebAccount extends Error {}

let shared: AiConnect | undefined

// Load the browser wallet only after a user opens the connection UI.
// This app never selects a stored web account or requests free completions.
export function walletClient(): AiConnect {
  // The pinned SDK can auto-resume web accounts on a shared origin. Check
  // only for the storage slot, without reading or modifying its contents.
  let stored = false
  try { stored = 'aiconnect:web-account' in window.localStorage } catch { /* Storage may be disabled. */ }
  if (stored) throw new ExistingWebAccount()
  return shared ??= new AiConnect({
    siteKey: import.meta.env.VITE_TENSORPASS_SITE_KEY?.trim() || undefined,
    freeAnswers: false,
  })
}

export function isWallet(state: ConnectionState) {
  return state.status === 'connected' && !state.account
}

export function useConnectionBadge(client: AiConnect | undefined) {
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    if (!client) return
    setConnected(isWallet(client.state))
    return client.subscribe(state => setConnected(isWallet(state)))
  }, [client])
  return connected
}

export async function openAndroidApp(client: AiConnect) {
  if (client.walletRoute.kind !== 'androidApp') return
  await client.handOverToApp()
  if (client.localAccess === 'denied') throw new Error('Android wallet unavailable')
}

export function installLink(client: AiConnect) {
  const route = client.walletRoute
  if (route.kind === 'iphoneSafari' || route.kind === 'iphoneBrowser') return route.appUrl
  if (route.kind === 'androidApp') return 'https://play.google.com/store/apps/details?id=app.tensorpass.aiwallet'
  return client.installUrl
}
