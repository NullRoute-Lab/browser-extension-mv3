const assert = require('node:assert/strict')

async function checkScriptlet(browser, popup, retry) {
  // A signed-out Windscribe worker disables its lists on first startup.
  // Wait for that transition, then configure the fixture through uBOL's API.
  await retry(() => popup.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length === 0), 'signed-out blocker initialization')
  await popup.evaluate(() => chrome.runtime.sendMessage({
    what: 'applyRulesets', from: 'popup', enabledRulesets: ['ublock-filters', 'easyprivacy'],
  }))
  const bundle = 'rulesets/scripting/scriptlet/main/ublock-filters.js'
  const level = await popup.evaluate(() => chrome.runtime.sendMessage({
    what: 'setFilteringMode', hostname: 'www.tradingview.com', level: 3,
  }))
  assert.equal(level, 3)
  await retry(() => popup.evaluate(async file => {
    const scripts = await chrome.scripting.getRegisteredContentScripts()
    return scripts.some(s => s.world === 'MAIN' && s.js?.some(js => js.endsWith(file)))
  }, bundle), 'registered uBlock filters MAIN-world scriptlet')

  const page = await browser.newPage()
  const exceptions = []
  const network = []
  page.on('pageerror', err => exceptions.push(err.message))
  await page.setRequestInterception(true)
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.protocol === 'chrome-extension:') return request.continue()
    const route = url.pathname
    network.push(route)
    if (request.isNavigationRequest()) {
      return request.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Fetch fixture</title>' })
    }
    if (route === '/offline') return request.abort('connectionreset')
    return request.respond({ status: route === '/missing' ? 404 : 200, body: 'fixture' })
  })
  // Chromium injects the registered bundle at document_start. CDP serves a
  // local document at the matching origin without contacting the public site.
  await page.goto('https://www.tradingview.com/')
  const result = await page.evaluate(async () => {
    const outcome = promise => promise.then(r => r.status, err => err.name)
    const aborted = AbortSignal.abort()
    const blocked = new Request(new URL('/doubleclick/blocked', location.href), { signal: aborted })
    const reason = new Error('test cancellation')
    const controller = new AbortController()
    const pending = fetch('/doubleclick/pending', { signal: controller.signal }).then(() => false, err => err === reason)
    controller.abort(reason)
    return {
      success: await (await fetch('/ok')).text(),
      missing: await outcome(fetch('/missing')),
      failure: await outcome(fetch('/offline')),
      aborted: await outcome(fetch('/aborted', { signal: aborted })),
      filtered: await (await fetch('/doubleclick/matched')).text(),
      matchedAbort: await outcome(fetch(blocked)),
      overridden: await outcome(fetch(blocked, { signal: null })),
      pendingReason: await pending,
    }
  })
  assert.deepEqual(result, {
    success: 'fixture', missing: 404, failure: 'TypeError', aborted: 'AbortError',
    filtered: '', matchedAbort: 'AbortError', overridden: 200, pendingReason: true,
  })
  assert.ok(network.includes('/offline') && !network.some(p => p.includes('doubleclick')))
  assert.deepEqual(exceptions, [], 'a handled rejection created an additional uncaught exception')

  // Negative control: verify that a site which drops its rejected promise
  // still gets an unhandled rejection. No listener suppresses page exceptions.
  const unhandled = page.waitForFunction(() => window.fixtureUnhandled === 'TypeError')
  await page.evaluate(() => {
    addEventListener('unhandledrejection', event => { window.fixtureUnhandled = event.reason.name }, { once: true })
    void fetch('/offline')
  })
  await unhandled
  await page.close()
}

async function checkTabClosure(browser, popup, retry) {
  // A test-only content script holds an async response on an inactive tab.
  // Wait for acknowledgement before each real discard/close operation.
  for (const action of ['discard', 'remove']) {
    const page = await browser.newPage()
    await page.setRequestInterception(true)
    page.on('request', req => req.url().startsWith('chrome-extension:') ? req.continue() :
      req.respond({ status: 200, contentType: 'text/html', body: '<title>Port fixture</title>' }))
    await page.goto('http://runtime-tab.test/')
    await popup.bringToFront()
    const id = await popup.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'http://runtime-tab.test/*' })
      if (!tab || tab.active) throw new Error('Expected an inactive fixture tab')
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        chrome.runtime.onMessage.addListener((message, _sender, respond) => {
          if (message !== 'hold-fixture-response') return false
          globalThis.heldFixtureResponse = respond
          return true
        })
      } })
      window.fixturePortError = undefined
      chrome.tabs.sendMessage(tab.id, 'hold-fixture-response', () => {
        window.fixturePortError = chrome.runtime.lastError?.message || 'unexpected reply'
      })
      return tab.id
    })
    await retry(() => popup.evaluate(async tabId => {
      const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: () => !!globalThis.heldFixtureResponse })
      return frame.result
    }, id), 'pending asynchronous tab response')
    const discarded = await popup.evaluate(async (id, action) => {
      if (action === 'discard') return chrome.tabs.discard(id)
      await chrome.tabs.remove(id)
    }, id, action)
    // Chrome 159 can retain the channel while the tab is discarded. Confirm
    // the discard, then close the tab and require a real disconnection.
    if (action === 'discard') {
      assert.equal(discarded.discarded, true)
      await popup.evaluate(id => chrome.tabs.remove(id), discarded.id)
    }
    await popup.waitForFunction(() => typeof window.fixturePortError === 'string')
    const message = await popup.evaluate(() => window.fixturePortError)
    assert.match(message, /(?:message (?:port|channel) closed before a response was received|tab was closed)/i)
  }
}

module.exports = { checkScriptlet, checkTabClosure }
