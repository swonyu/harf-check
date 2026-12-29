import { expect, test, type Page } from '@playwright/test'

type Mode = 'success' | 'wrongToken' | 'nonArabic' | 'pending' | 'decline'
type Message = { role: string; content: unknown }
type ChatParams = { messages: Message[]; tools?: { name: string }[] }
type Link = { connected: false } | { connected: true; providerName: string; model: string }
type Reply = {
  model: string
  finishReason: 'stop'
  message: { role: 'assistant'; content: string }
}
type Harness = {
  chats: ChatParams[]
  methods: string[]
  setMode: (mode: Mode) => void
  changeLink: (link: Link) => void
  finish: () => void
}

declare global {
  interface Window {
    harfWalletTest: Harness
    aiwallet: {
      isAIWallet: true
      host: 'extension'
      onLink: (listener: (link: Link) => void) => () => void
      request: (method: string, params?: ChatParams, onEvent?: unknown, signal?: AbortSignal) => Promise<unknown>
    }
  }
}

test.beforeEach(async ({ page, context, baseURL }) => {
  // Only the local app is reachable. The synthetic wallet never calls a provider.
  const origin = new URL(baseURL!).origin
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    return route.abort()
  })
  await page.addInitScript(() => {
    let mode: Mode = 'success'
    let link: Link = { connected: false }
    const listeners = new Set<(link: Link) => void>()
    let complete: (() => void) | undefined
    const chats: ChatParams[] = []
    const methods: string[] = []
    const reply = (translation: string): Reply => ({
      model: 'synthetic',
      finishReason: 'stop',
      message: { role: 'assistant', content: JSON.stringify({ translation }) },
    })
    window.harfWalletTest = {
      chats, methods,
      setMode(value) { mode = value },
      changeLink(value) {
        link = value
        for (const listener of listeners) listener(link)
      },
      finish() { complete?.() },
    }
    window.aiwallet = {
      isAIWallet: true,
      host: 'extension',
      onLink(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      async request(method, params) {
        methods.push(method)
        if (method === 'status') return link
        if (method === 'connect') {
          if (mode === 'decline') throw Object.assign(new Error('Synthetic refusal'), { reason: 'declined' })
          link = { connected: true, providerName: 'Test account A', model: 'synthetic' }
          return link
        }
        if (method === 'disconnect') {
          link = { connected: false }
          return link
        }
        if (method === 'chat' && params) {
          chats.push(structuredClone(params))
          if (mode === 'pending') {
            // Deliberately ignore cancellation to test handling of a late reply.
            return new Promise<Reply>(resolve => { complete = () => resolve(reply('سيصل طلبك يوم {date}')) })
          }
          if (mode === 'wrongToken') return reply('سيصل طلبك يوم {wrong}')
          if (mode === 'nonArabic') return reply('Delivery on {date}')
          return reply('سيصل طلبك يوم {date}')
        }
        throw new Error('Unexpected synthetic wallet method')
      },
    }
  })
})

async function openSuggestion(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'delivery.estimate' })).toBeVisible()
  await page.getByRole('button', { name: 'Suggest with AI' }).click()
  await expect(page.getByRole('dialog', { name: 'Suggest a translation' })).toBeVisible()
}

async function connect(page: Page) {
  await page.getByRole('button', { name: 'Connect wallet' }).click()
  await expect(page.getByText('Only this text pair and its placeholders go to your AI provider.', { exact: false })).toBeVisible()
}

test('consent, scoped request, manual application and save', async ({ page }) => {
  await openSuggestion(page)
  await connect(page)
  expect(await page.evaluate(() => window.harfWalletTest.chats.length)).toBe(0)
  await page.getByRole('button', { name: 'Get suggestion' }).click()
  await expect(page.getByText('Placeholder check passed')).toBeVisible()
  const chats = await page.evaluate(() => window.harfWalletTest.chats)
  expect(chats).toHaveLength(1)
  const user = chats[0].messages.filter(message => message.role === 'user')
  expect(user).toHaveLength(1)
  expect(JSON.parse(user[0].content as string)).toEqual({
    english: 'Your order arrives on {date}',
    arabicDraft: 'سيصل طلبك يوم',
    placeholders: ['{date}'],
  })
  expect(chats[0].tools?.map(tool => tool.name)).toEqual(['check_translation'])
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
  // The editor is inert while the dialog is open, but its value remains unchanged.
  await page.getByRole('button', { name: 'Use in editor' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم {date}')
  await page.getByRole('button', { name: 'Save & next' }).click()
  await expect(page.getByText('Edit saved in this tab')).toBeVisible()
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const exported = await page.getByRole('dialog').getByLabel('Arabic translation').inputValue()
  expect(JSON.parse(exported).delivery.estimate).toBe('سيصل طلبك يوم {date}')
})

for (const [mode, message] of [
  ['wrongToken', 'The suggestion changed a placeholder. It was rejected.'],
  ['nonArabic', 'The answer was not a single Arabic translation.'],
] as const) {
  test(`rejects ${mode} without changing the draft`, async ({ page }) => {
    await openSuggestion(page)
    await page.evaluate(value => window.harfWalletTest.setMode(value), mode)
    await connect(page)
    await page.getByRole('button', { name: 'Get suggestion' }).click()
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByRole('button', { name: 'Use in editor' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
  })
}

for (const transition of ['switch', 'disconnect'] as const) {
  test(`${transition} invalidates a pending reply and a displayed answer`, async ({ page }) => {
    await openSuggestion(page)
    await connect(page)
    const change = () => page.evaluate(kind => window.harfWalletTest.changeLink(
      kind === 'switch'
        ? { connected: true, providerName: 'Test account B', model: 'synthetic' }
        : { connected: false },
    ), transition)
    await page.evaluate(() => window.harfWalletTest.setMode('pending'))
    await page.getByRole('button', { name: 'Get suggestion' }).click()
    await expect(page.getByText('Checking a suggestion…')).toBeVisible()
    await change()
    await expect(page.getByRole('alert')).toContainText('The connection changed.')
    await page.evaluate(() => window.harfWalletTest.finish())
    await expect(page.getByRole('button', { name: 'Use in editor' })).toHaveCount(0)
    if (transition === 'disconnect') await connect(page)
    await page.evaluate(() => window.harfWalletTest.setMode('success'))
    await page.getByRole('button', { name: 'Get suggestion' }).click()
    await expect(page.getByRole('button', { name: 'Use in editor' })).toBeVisible()
    await change()
    await expect(page.getByRole('button', { name: 'Use in editor' })).toHaveCount(0)
    await expect(page.getByRole('button', {
      name: transition === 'disconnect' ? 'Connect wallet' : 'Get suggestion',
    })).toBeVisible()
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
  })
}

test('cancelling a displayed suggestion leaves the editor unchanged', async ({ page }) => {
  await openSuggestion(page)
  await connect(page)
  await page.getByRole('button', { name: 'Get suggestion' }).click()
  await expect(page.getByRole('button', { name: 'Use in editor' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
  await expect(page.getByRole('button', { name: 'Save & next' })).toBeDisabled()
})

test('wallet refusal and stopping a request leave the draft unchanged', async ({ page }) => {
  await openSuggestion(page)
  await page.evaluate(() => window.harfWalletTest.setMode('decline'))
  await page.getByRole('button', { name: 'Connect wallet' }).click()
  await expect(page.getByText('Connection cancelled. You can reconnect whenever you are ready.')).toBeVisible()
  expect(await page.evaluate(() => window.harfWalletTest.chats.length)).toBe(0)
  await page.evaluate(() => window.harfWalletTest.setMode('success'))
  await connect(page)
  await page.evaluate(() => window.harfWalletTest.setMode('pending'))
  await page.getByRole('button', { name: 'Get suggestion' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByRole('alert')).toContainText('Request cancelled. Your draft is unchanged.')
  await page.evaluate(() => window.harfWalletTest.finish())
  await expect(page.getByRole('button', { name: 'Use in editor' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم')
})

test('a wallet status update leaves a local sample available for review', async ({ page }) => {
  await openSuggestion(page)
  await page.getByRole('button', { name: 'Try sample fix' }).click()
  await expect(page.getByText('Sample fix', { exact: true })).toBeVisible()
  await page.evaluate(() => window.harfWalletTest.changeLink({
    connected: true, providerName: 'Test account B', model: 'synthetic',
  }))
  await page.getByRole('button', { name: 'Use in editor' }).click()
  await expect(page.locator('#translation')).toHaveValue('سيصل طلبك يوم {date}')
  expect(await page.evaluate(() => window.harfWalletTest.chats)).toHaveLength(0)
})
