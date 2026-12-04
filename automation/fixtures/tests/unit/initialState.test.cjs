const assert = require('node:assert/strict')
const { afterEach, test } = require('node:test')
const { Store } = require('@eduardoac-skimlinks/webext-redux')

global.self = global
const portName = 'WS_BROWSER_EXTENSION_STORE'
const closed = 'The message port closed before a response was received.'
const asyncClosed = 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received.'

function openPage() {
  const requests = []
  let receive
  let callbackError
  let reads = 0
  global.chrome = {
    runtime: {
      onMessage: { addListener(fn) { receive = fn } },
      sendMessage(_id, message, _options, callback) { requests.push({ message, callback }) },
      get lastError() {
        reads++
        return callbackError
      },
    },
  }
  const store = new Store({ portName })
  function reply(response, reason) {
    const { message, callback } = requests.shift()
    assert.equal(message.type, 'chromex.fetch_state')
    callbackError = reason && { message: reason }
    const before = reads
    try {
      callback(response)
      if (reason) assert.ok(reads > before, 'lastError must be read during the failing callback')
    } finally { callbackError = undefined }
  }
  return { store, reply, requests, broadcast(payload) { receive({ type: 'chromex.state', portName, payload }) } }
}

afterEach(() => { delete global.chrome })

for (const reason of [closed, asyncClosed, 'Could not establish connection. Receiving end does not exist.']) {
  test('a lost initial read can recover: ' + reason, async () => {
    const page = openPage()
    page.reply(undefined, reason)
    assert.equal(page.requests.length, 1)
    page.reply({ type: 'chromex.fetch_state', payload: { count: 7 } })
    await page.store.ready()
    assert.equal(page.store.getState().count, 7)
    assert.equal(page.requests.length, 0)
  })
}

test('a late callback after a full state broadcast cannot erase newer state', async () => {
  for (const reason of [closed, undefined]) {
    const page = openPage()
    page.broadcast({ count: 2 })
    page.reply(reason ? undefined : { type: 'chromex.fetch_state', payload: { count: 1 } }, reason)
    await page.store.ready()
    assert.equal(page.store.getState().count, 2)
    assert.equal(page.requests.length, 0)
  }
})

test('repeated closure, genuine errors and malformed replies reach the ready caller', async () => {
  for (const reason of [closed, 'Access denied', undefined]) {
    const page = openPage()
    const rejected = assert.rejects(page.store.ready(), /Initial Redux state/)
    page.reply(undefined, reason)
    if (reason === closed) page.reply(undefined, reason)
    await rejected
    assert.equal(page.requests.length, 0)
  }
})
