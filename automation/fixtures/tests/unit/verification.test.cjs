const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load, clock } = require('../helpers/candidate.cjs')

const tick = () => new Promise(resolve => setImmediate(resolve))
const address = '192.0.2.1'
const response = body => ({ ok: true, text: async () => body })
const primary = 'checkip.windscribe.com'
const fallback = 'checkip.cdn8088.com'

function fixture() {
  const timers = clock()
  const logs = []
  const requests = []
  const chrome = {
    runtime: {
      getURL: path => 'chrome-extension://fixture/' + path,
      ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
      getContexts: async () => [{}],
      sendMessage: async () => ({ status: 'ok' }),
    },
    offscreen: { Reason: { WORKERS: 'WORKERS', IFRAME_SCRIPTING: 'IFRAME_SCRIPTING' } },
  }
  const modules = {
    'services/debugLog': { pushToDebugLog: async log => logs.push(log) },
    'utils/constants': { ENVS: { API_URL: 'windscribe.com' } },
    'api/doh': { fetchDoh: async () => 'dynamic.test' },
    'utils/getErrorMessage': { default: err => err.message },
    'serialize-error': { serializeError: err => err.name },
  }
  const api = { fetch: async () => response(address) }
  const globals = {
    ...timers, chrome, require: name => modules[name],
    fetch: (url, options) => {
      requests.push(new URL(url).hostname)
      assert.equal(options.cache, 'no-store')
      return api.fetch(options.signal, requests.length)
    },
  }
  const controller = 'services/offscreenActions/offscreenController'
  modules[controller] = load(controller, globals)
  const { default: check, NO_IP } = load('services/proxyAuth/checkIp', globals)
  return { ...modules[controller], chrome, api, logs, requests, timers, check, NO_IP }
}

test('probe failures and closed ports leave real verification available', async () => {
  for (const status of ['network', 'aborted', 'timeout', 'http', 'worker', 'worker-timeout', 'port', 'invalid-response']) {
    const f = fixture()
    let calls = 0
    f.chrome.runtime.sendMessage = async message => {
      calls++
      assert.equal(message.type, 'fireNoSSLRequest')
      if (status === 'port') throw Error('The message port closed before a response was received.')
      if (status === 'invalid-response') return undefined
      return { status }
    }
    assert.equal(await f.check(), address)
    assert.equal(calls, 1)
    assert.deepEqual(f.requests, [primary])
    assert.ok(f.logs[0].message.includes(status))
    f.timers.check()
  }
})

test('missing document, concurrent creation failure and later successful recreation', async () => {
  const f = fixture()
  f.chrome.runtime.getContexts = async () => []
  let creations = 0
  f.chrome.offscreen.createDocument = async ({ reasons }) => {
    assert.ok(reasons.includes('WORKERS'))
    if (++creations === 1) throw Error('unavailable')
  }
  let sends = 0
  f.chrome.runtime.sendMessage = async () => { sends++; return { status: 'ok' } }
  const setup = f.setupOffscreenDocument()
  assert.equal(await f.check(), address)
  assert.equal(await setup, false)
  assert.equal(creations, 1)
  assert.equal(sends, 0)
  assert.equal(await f.check(), address)
  assert.equal(creations, 2)
  assert.equal(sends, 1)
  f.timers.check()
})

test('a late context lookup cannot start an expired operation', async () => {
  const f = fixture()
  let resolve
  f.chrome.runtime.getContexts = () => new Promise(r => { resolve = r })
  let creations = 0
  f.chrome.offscreen.createDocument = async () => { creations++ }
  const pending = f.check()
  f.timers.fire(3000)
  assert.equal(await pending, address)
  resolve([])
  await tick()
  assert.equal(creations, 0)
  f.timers.check()
})

test('a lost reply times out once, concurrent callers verify separately, late replies cannot satisfy a new check', async () => {
  const f = fixture()
  const replies = []
  f.chrome.runtime.sendMessage = () => new Promise(resolve => replies.push(resolve))
  const pending = Promise.all([f.check(), f.check()])
  await tick()
  assert.equal(replies.length, 1)
  f.timers.fire(4000)
  assert.deepEqual(await pending, [address, address])
  assert.match(f.logs[0].message, /message-timeout/)
  const next = f.check()
  await tick()
  replies[0]({ status: 'ok' })
  await tick()
  assert.equal(f.requests.length, 2)
  replies[1]({ status: 'ok' })
  assert.equal(await next, address)
  assert.equal(f.requests.length, 3)
  f.timers.check()
})

test('real IP timeout advances to backup and invalid responses reach dynamic lookup', async () => {
  const f = fixture()
  f.api.fetch = (signal, n) => n === 1
    ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    : response(n === 2 ? '999.999.999.999' : '2001:db8::1\n')
  const pending = f.check()
  await tick()
  f.timers.fire(3000)
  assert.equal(await pending, '2001:db8::1')
  assert.deepEqual(f.requests, [primary, fallback, 'checkip.dynamic.test'])
  f.timers.check()
})

test('neither a successful nor a failed probe supplies an IP when verification fails', async () => {
  for (const status of ['ok', 'network']) {
    const f = fixture()
    f.chrome.runtime.sendMessage = async () => ({ status, data: address })
    f.api.fetch = async (_, n) => {
      if (n === 1) throw new TypeError('network')
      if (n === 2) return { ok: false, status: 500, text: async () => address }
      return response(':::')
    }
    assert.equal(await f.check(), f.NO_IP)
    assert.equal(f.requests.length, 3)
    f.timers.check()
  }
})

test('only active PAC and Cruise Control proxy 407 challenges receive credentials', async () => {
  const logs = []
  const { authRequiredHandler } = load('pages/background/eventHandlers/authRequiredHandler', {
    require: () => ({ pushToDebugLog: log => logs.push(log) }),
  })
  const state = {
    proxy: { status: 'connecting', hosts: [{ hostname: 'first.test' }, { hostname: 'second.test' }] },
    autopilot: { autopilotSelected: true, cruiseControlList: [{ hosts: [{ hostname: 'cruise.test' }] }] },
    serverCredentials: { username: btoa('fixture'), password: btoa('loopback') },
  }
  const handle = authRequiredHandler(Promise.resolve({ getState: () => state }))
  async function challenge(host, expected, statusCode = 407, isProxy = true) {
    const replies = []
    await handle({ challenger: { host }, statusCode, isProxy }, result => replies.push(result))
    assert.equal(replies.length, 1)
    assert.equal(replies[0].authCredentials?.username, expected ? 'fixture' : undefined)
  }
  await challenge('FIRST.test', true)
  await challenge('second.test', true)
  await challenge('cruise.test', true)
  state.autopilot.autopilotSelected = false
  await challenge('cruise.test', false)
  await challenge('other.test', false)
  await challenge('first.test', false, 401)
  await challenge('first.test', false, 407, false)
  for (const status of ['off', 'disconnecting']) {
    state.proxy.status = status
    await challenge('first.test', false)
  }
  assert.deepEqual(logs, [])
})

test('direct disconnect has no proxy challenge, and a reconnect stops stale retries', async () => {
  const f = fixture()
  let current = true
  let sends = 0
  f.chrome.runtime.sendMessage = async () => { sends++ }
  f.api.fetch = async () => {
    current = false
    throw new TypeError('old route')
  }
  assert.equal(await f.check({ direct: true, isCurrent: () => current }), f.NO_IP)
  assert.equal(sends, 0)
  assert.deepEqual(f.requests, [primary])
  f.timers.check()
})

test('a verification reply from a superseded route is ignored', async () => {
  const f = fixture()
  let current = true
  f.api.fetch = async () => {
    current = false
    return response(address)
  }
  assert.equal(await f.check({ isCurrent: () => current }), f.NO_IP)
  f.timers.check()
})

test('API and asset fallback retain production domains and clear rejected request timers', async () => {
  for (const assets of [false, true]) {
    const timers = clock()
    const requests = []
    const actions = []
    const modules = {
      'utils/constants': { NODE_ENV: 'production', ENVS: { API_URL: 'windscribe.com', BACKUP_API_URL: 'totallyacdn.com' } },
      'services/browserApi': { default: { getStateFromStorage: async () => ({ 1: { workingApi: 'windscribe.com' } }) } },
      'state/slices/workingApi': { setWorkingApi: domain => domain },
      './doh': { fetchDoh: async () => 'dynamic.test' },
    }
    const { sendRequest } = load('api/sendRequest', {
      ...timers, require: name => modules[name],
      fetch: async url => {
        requests.push(new URL(url).hostname)
        if (requests.length < 3) throw new TypeError('network')
        return { json: async () => ({ data: 'fixture' }) }
      },
    })
    const result = await sendRequest(action => actions.push(action), 'GET', 'fixture', undefined, assets)
    assert.equal(result.data, 'fixture')
    assert.deepEqual(actions, ['dynamic.test'])
    const prefix = assets ? 'assets.' : 'api.'
    assert.deepEqual(requests, ['windscribe.com', 'totallyacdn.com', 'dynamic.test'].map(d => prefix + d))
    timers.check()
  }
})
