const assert = require('node:assert/strict')
const fs = require('node:fs')
const { test } = require('node:test')
const vm = require('node:vm')
const { load, clock } = require('../helpers/candidate.cjs')

function hub() {
  const timers = clock()
  const workers = []
  const faults = {}
  class Worker {
    constructor(url) {
      assert.equal(url, './checkIp.worker.js')
      if (faults.start) throw Error('failed to construct worker')
      this.events = new Map()
      workers.push(this)
    }
    addEventListener(name, fn) { assert.ok(!this.events.has(name)); this.events.set(name, fn) }
    removeEventListener(name, fn) { assert.equal(this.events.get(name), fn); this.events.delete(name) }
    postMessage(data) {
      assert.equal(data, 'nossl_call')
      if (faults.send) throw Error('failed to post')
    }
    terminate() { assert.equal(this.events.size, 0); this.terminated = true }
  }
  let listener
  const getLogs = async () => ['fixture log']
  load('services/offscreenActions/offscreenHub', {
    ...timers, Worker,
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn } } } },
    window: { addEventListener() {} },
    require: () => ({ setTheme: async () => { throw Error('fixture failure') },
      sendApplyRulesSetMessageToUblock: getLogs, sendFilteringModeMessagesToUblock: getLogs }),
  })
  const reply = (type = 'fireNoSSLRequest', data) => new Promise(resolve => {
    assert.equal(listener({ target: 'offscreen', type, data }, {}, resolve), true)
  })
  return { listener, workers, timers, reply, faults }
}

test('offscreen answers owned work and releases unrelated messages', async () => {
  const { listener, reply, workers } = hub()
  const unexpected = () => assert.fail('listener claimed another message')
  assert.equal(listener({ type: 'chromex.fetch_state' }, {}, unexpected), false)
  assert.equal(listener({ target: 'offscreen', type: 'unknown' }, {}, unexpected), false)
  assert.match((await reply('migrateTheme')).logs[0].message, /fixture failure/)
  assert.equal((await reply('applyBlockerSettings', [])).logs[0], 'fixture log')
  assert.equal(workers.length, 0)
})

for (const fault of ['error', 'messageerror', 'timeout', 'start', 'send']) {
  test('offscreen shares work, cleans up and creates a fresh worker after ' + fault, async () => {
    const { workers, timers, reply, faults } = hub()
    faults[fault] = true
    const both = Promise.all([reply(), reply()])
    assert.equal(workers.length, fault === 'start' ? 0 : 1)
    const previous = workers[0]
    const late = previous?.events.get('message')
    if (fault === 'timeout') timers.fire(3500)
    if (fault.endsWith('error')) previous.events.get(fault)()
    for (const result of await both) assert.equal(result.status, fault === 'timeout' ? 'worker-timeout' : 'worker')
    if (previous) assert.ok(previous.terminated)
    timers.check()
    faults[fault] = false
    const next = reply()
    late?.({ data: { status: 'network' } })
    const current = workers.at(-1)
    assert.notEqual(current, previous)
    current.events.get('message')({ data: { status: 'ok' } })
    assert.equal((await next).status, 'ok')
    assert.ok(current.terminated)
    timers.check()
  })
}

const worker = fs.readFileSync('src/services/offscreenActions/checkIp.worker.js', 'utf8')
async function runWorker(run, timeout = false) {
  const replies = []
  const timers = clock()
  const self = { postMessage: value => replies.push(value) }
  let signal
  const fetch = (url, options) => {
    assert.equal(url, 'https://nosslscribe.com')
    assert.equal(options.cache, 'no-store')
    assert.deepEqual(Object.keys(options).sort(), ['cache', 'signal'])
    signal = options.signal
    return run(signal)
  }
  vm.runInNewContext(worker, { self, ...timers, fetch, TypeError, AbortController })
  const pending = self.onmessage({ data: 'nossl_call' })
  if (timeout) timers.fire(3000)
  await pending
  timers.check()
  assert.equal(signal.aborted, timeout)
  assert.equal(replies.length, 1)
  assert.deepEqual(Object.keys(replies[0]), ['status'])
  return replies[0].status
}

test('fetch rejection does not expose a URL, response body or a guessed diagnosis', async () => {
  for (const reason of ['InvalidLocalNetworkAccess: public / unknown', 'DNS', 'TCP reset', 'TLS']) {
    assert.equal(await runWorker(() => Promise.reject(new TypeError(reason))), 'network')
  }
  assert.equal(await runWorker(() => Promise.reject(new DOMException('cancelled', 'AbortError'))), 'aborted')
  assert.equal(await runWorker(() => { throw new Error('unexpected') }), 'worker')
  for (const ok of [true, false]) {
    assert.equal(await runWorker(() => ({ ok, text: () => assert.fail('body read') })), ok ? 'ok' : 'http')
  }
})

test('worker aborts a pending fetch on its own deadline', async () => {
  const result = await runWorker(signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }), true)
  assert.equal(result, 'timeout')
})
