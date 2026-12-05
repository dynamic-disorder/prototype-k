/**
 * Offline test for the composer balance pill: loads the real client bundle in a
 * VM with fake React hooks and browser globals, then asserts both dock entries.
 * No browser, no Host, no credential.
 *
 * Run: node test/balance-pill.test.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'lib', 'client.js'), 'utf8')

let captured = null
const intervals = new Map()
let nextInterval = 1
const sandbox = {
  window: {
    __ModuleLoader__: { load(spec) { captured = spec } },
    __DSH_BOOT__: { release: { version: '0.2.2-rc.5' } },
    setInterval(fn) { intervals.set(nextInterval, fn); return nextInterval++ },
    clearInterval(id) { intervals.delete(id) },
    addEventListener() {},
    removeEventListener() {},
  },
  document: { hidden: false, addEventListener() {}, removeEventListener() {} },
  navigator: { language: 'en-US' },
  console,
  Date,
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
if (captured === null) throw new Error('module loader was not called')
if (captured.id !== 'dsh-balance-pill') throw new Error('module id mismatch: ' + captured.id)

// Minimal hook runtime shaped like React's.
const hooks = []
const effects = []
let cursor = 0
const react = {
  createElement(type, props, ...children) {
    return { type, props: { ...props, children } }
  },
  useState(initial) {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = initial
    return [hooks[index], (value) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value }]
  },
  useRef(initial) {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = { current: initial }
    return hooks[index]
  },
  useEffect(effect) {
    effects.push(effect)
  },
}

let metadata = null
const remote = {
  account: {
    async getBalance(client) {
      metadata = client
      return {
        ok: true,
        value: {
          status: 'ready',
          value: [{ currency: 'USD', balance: '12.34' }],
          bonusWallets: [{ currency: 'USD', balance: '0.50' }],
        },
      }
    },
  },
}

const registrations = []
const ctx = {
  locale: { getSnapshot: () => ({ active: 'en-US' }) },
  slots: {
    inject(_name, generator) { for (const entry of generator()) void entry },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
  remote,
}

const mod = captured.factory((id) => {
  if (id === 'react') return react
  throw new Error('unexpected require: ' + id)
})
if (typeof mod.apply !== 'function') throw new Error('apply missing')
mod.apply(ctx)

if (registrations.length !== 2) throw new Error('expected two dock entries, got ' + registrations.length)
const byId = new Map(registrations.map((entry) => [entry.options.id, entry]))
const balanceEntry = byId.get('balance')
const googleEntry = byId.get('google-balance')
if (balanceEntry === undefined || balanceEntry.options.name !== 'conversation.composer.dock') throw new Error('balance entry missing')
if (googleEntry === undefined || googleEntry.options.name !== 'conversation.composer.dock') throw new Error('google entry missing')

const textOf = (element) => Array.isArray(element.props.children)
  ? element.props.children.join('')
  : String(element.props.children)

function render(component, props = {}) {
  cursor = 0
  effects.length = 0
  return component(props)
}

// The balance entry waits for its read, then renders the paid and bonus wallets.
if (render(balanceEntry.component) !== null) throw new Error('balance pill should wait for the read')
for (const effect of effects) effect()
await new Promise((resolve) => setTimeout(resolve, 20))
const balanceElement = render(balanceEntry.component)
if (balanceElement === null) throw new Error('balance pill missing after the read')
if (textOf(balanceElement) !== '$12.34 · $0.50 bonus') throw new Error('balance text: ' + textOf(balanceElement))
if (metadata === null || metadata.version !== '0.2.2-rc.5') throw new Error('client metadata version: ' + JSON.stringify(metadata))
if (metadata.locale !== 'en_US') throw new Error('client metadata locale: ' + metadata.locale)

// The Google entry is pure selection logic.
const selection = (provider) => ({ next: { provider, model: provider + '-model' }, lastUsed: null })
const google = render(googleEntry.component, { useProjection: () => selection('google') })
if (google === null) throw new Error('google pill missing')
if (textOf(google) !== 'Google: n/a') throw new Error('google text: ' + textOf(google))
if (render(googleEntry.component, { useProjection: () => selection('deepseek-official') }) !== null) throw new Error('google pill must hide for DeepSeek')
if (render(googleEntry.component, { useProjection: () => selection('ollama') }) !== null) throw new Error('google pill must hide for local models')
if (render(googleEntry.component, { useProjection: () => ({ next: null, lastUsed: null }) }) !== null) throw new Error('google pill must hide with no selection')

console.log('ok balance=%s google=%s version=%s', textOf(balanceElement), textOf(google), metadata.version)
