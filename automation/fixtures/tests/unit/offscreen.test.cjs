const assert = require('node:assert/strict')
const fs = require('node:fs')
const { test } = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

// Run the candidate's actual response listener with controllable worker events.
const source = fs.readFileSync('src/services/offscreenActions/offscreenHub.ts', 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText

test('offscreen responds to owned work on both outcomes and releases unrelated messages', async () => {
  const events = new Map()
  let posts = 0
  class Worker {
    addEventListener(name, fn) { assert.ok(!events.has(name)); events.set(name, fn) }
    removeEventListener(name, fn) { assert.equal(events.get(name), fn); events.delete(name) }
    postMessage() { posts++ }
  }
  let listener
  const getLogs = async () => ['fixture log']
  vm.runInNewContext(compiled, {
    exports: {}, Worker, Error,
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn } } } },
    window: { addEventListener() {} },
    require: () => ({ setTheme: async () => { throw Error('fixture failure') },
      sendApplyRulesSetMessageToUblock: getLogs, sendFilteringModeMessagesToUblock: getLogs }),
  })
  const unexpected = () => assert.fail('listener claimed another message')
  assert.equal(listener({ type: 'chromex.fetch_state' }, {}, unexpected), false)
  assert.equal(listener({ target: 'offscreen', type: 'unknown' }, {}, unexpected), false)
  const reply = (type, data) => new Promise(resolve => {
    assert.equal(listener({ target: 'offscreen', type, data }, {}, resolve), true)
  })
  assert.match((await reply('migrateTheme')).logs[0].message, /fixture failure/)
  assert.equal((await reply('applyBlockerSettings', [])).logs[0], 'fixture log')
  const first = reply('fireNoSSLRequest')
  const second = reply('fireNoSSLRequest')
  assert.equal(posts, 1)
  events.get('error')({ message: 'worker failure' })
  for (const result of await Promise.all([first, second])) assert.match(result.logs[0].message, /worker failure/)
  assert.equal(events.size, 0)
  const next = reply('fireNoSSLRequest')
  events.get('message')({ data: 'ok' })
  assert.equal((await next).res, 'ok')
  assert.equal(posts, 2)
  assert.equal(events.size, 0)
})
