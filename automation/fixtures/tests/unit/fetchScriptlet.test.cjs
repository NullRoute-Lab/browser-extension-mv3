const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { test } = require('node:test')

test('the generated TradingView rule preserves the exact native promise on an unmatched request', async () => {
  const script = fs.readFileSync('ubo-lite-mirror/chromium/rulesets/scripting/scriptlet/main/ublock-filters.js', 'utf8')
  const error = new TypeError('Failed to fetch')
  let result
  let calls = 0
  function nativeFetch() {
    calls++
    result = Promise.reject(error)
    return result
  }
  const context = {
    document: { location: { origin: 'https://www.tradingview.com' } },
    Request, Response, EventTarget, XMLHttpRequest: class {}, AbortSignal, setTimeout,
    fetch: nativeFetch, addEventListener() {},
  }
  context.self = context
  vm.runInNewContext(script, context)
  assert.notEqual(context.fetch, nativeFetch)
  const pending = context.fetch('https://www.tradingview.com/fixture')
  assert.equal(pending, result)
  await assert.rejects(pending, err => err === error)
  const url = 'https://www.tradingview.com/doubleclick/fixture'
  const controller = new AbortController()
  const reason = new Error('test abort')
  controller.signal.addEventListener('abort', e => e.stopImmediatePropagation())
  const filtered = context.fetch(url, { signal: controller.signal })
  controller.abort(reason)
  await assert.rejects(filtered, err => err === reason)
  assert.equal(await (await context.fetch(url)).text(), '')
  assert.equal(calls, 1)
})
