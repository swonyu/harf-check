import test from 'node:test'
import assert from 'node:assert/strict'
import { WalletRequestError, type ChatRequest, type ProviderSession } from '@tensorpass/aiconnect'
import { compare } from '../src/catalog.ts'
import { arabic, english, examples, exampleSession } from '../src/example.ts'
import { checker, describeFailure, messagesFor, readSuggestion, suggest } from '../src/suggestions.ts'

const pair = { source: 'Hello, {name}', target: 'مرحبًا' }
const fixed = 'مرحبًا يا {name}'
const signal = () => new AbortController().signal

test('only selected values and placeholders enter the user message', () => {
  const row = { ...pair, file: 'do-not-send.json', secretSibling: 'unrelated string' }
  const conversation = messagesFor(row)
  assert.equal(conversation.length, 2)
  assert.deepEqual(JSON.parse(String(conversation[1].content)), {
    english: pair.source, arabicDraft: pair.target, placeholders: ['{name}'],
  })
  assert.doesNotMatch(JSON.stringify(conversation), /do-not-send|unrelated string/)
  assert.throws(() => messagesFor({ ...pair, source: 'a'.repeat(4001) }), { problem: 'tooLong' })
})

test('the SDK runs each sample through the read-only tool before returning an edit', async () => {
  const flagged = compare(english, arabic).filter(row => row.issue !== 'ok')
  assert.equal(flagged.length, examples.size)
  for (const row of flagged) {
    const expected = examples.get(row.key)
    assert.ok(expected)
    const { source, target = '' } = row
    assert.equal(await suggest({ source, target }, exampleSession(expected), signal()), expected)
  }
})

test('incorrect tokens are reported to the model and the final result is independently checked', async () => {
  const tool = checker(pair.source)
  const bad = JSON.parse(String(await tool.callTool('check_translation', { translation: 'مرحبا {اسم}' })))
  assert.deepEqual(bad, { valid: false, problem: 'mismatch', missing: ['{name}'], extra: [] })
  await assert.rejects(tool.callTool('write_file', {}), /Unsupported/)
  const session: ProviderSession = {
    providerId: 'test', model: 'example',
    async chat(request: ChatRequest) {
      assert.equal(request.messages.length, 2)
      assert.equal(request.tools?.[0].name, 'check_translation')
      return { finishReason: 'stop', model: 'example', message: {
        role: 'assistant', content: JSON.stringify({ translation: 'مرحبًا بك' }),
      } }
    },
  }
  await assert.rejects(suggest(pair, session, signal()), { problem: 'mismatch' })
})

test('accepts a single Arabic result and rejects prose, unbalanced tokens, extra fields and ambiguous controls', () => {
  const good = JSON.stringify({ translation: fixed })
  assert.equal(readSuggestion(pair.source, good), fixed)
  assert.equal(readSuggestion(pair.source, '```json\n' + good + '\n```'), fixed)
  for (const text of ['oops', '{}', 'null', '["عربي"]', 'Here is ' + good, '{"translation":"مرحبًا {name}","extra":true}',
    ...['Hello {name}', '٢ {name}', 'أهلا {name}{name}', 'مرحبًا {{name}}', '\u202eمرحبًا {name}', '{name}', ''].map(translation => JSON.stringify({ translation }))]) {
    assert.throws(() => readSuggestion(pair.source, text))
  }
})

test('aborts stalled work on stop or deadline even if a provider ignores the signal', async () => {
  const stalled: ProviderSession = { providerId: 'test', model: 'example', chat: () => new Promise(() => {}) }
  const controller = new AbortController()
  const result = suggest(pair, stalled, controller.signal)
  controller.abort()
  await assert.rejects(result, { problem: 'cancelled' })
  await assert.rejects(suggest(pair, stalled, controller.signal), { problem: 'cancelled' })
  await assert.rejects(suggest(pair, stalled, signal(), 15), { problem: 'timedOut' })
})

test('wallet error codes lead to actionable messages without leaking provider text', () => {
  assert.equal(describeFailure(new WalletRequestError('private', 429, undefined, 'account_limit')), 'quota')
  assert.equal(describeFailure(new WalletRequestError('private', 403, undefined, 'wallet_locked')), 'disconnected')
  assert.equal(describeFailure(new Error('private')), 'providerError')
})
