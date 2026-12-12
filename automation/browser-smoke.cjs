// Offline smoke of the actual built extension, in a disposable profile inside
// a container without release credentials or network access.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { certificate, checkProxy } = require('./browser-proxy.cjs')
const { checkScriptlet, checkTabClosure } = require('./browser-runtime.cjs')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ci-browser-'))
const extension = path.join(tmp, 'extension')
const profile = path.join(tmp, 'profile')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function retry(fn, description, timeout = 45000) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try { if (await fn()) return } catch (err) { last = err }
    await sleep(500)
  }
  throw new Error(`${description} timed out${last ? `: ${last.message}` : ''}`)
}

async function main() {
  if (!process.env.CHROME_BINARY || !process.env.WS_EXPECTED_VERSION) throw new Error('Missing smoke-test configuration')
  fs.cpSync(path.resolve('build'), extension, { recursive: true, filter: source => path.basename(source) !== '_metadata' })
  let browser
  try {
    const { pin, tls } = certificate(tmp)
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_BINARY,
      headless: true,
      pipe: true,
      userDataDir: profile,
      timeout: 60000,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        `--ignore-certificate-errors-spki-list=${pin}`,
        '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
        '--host-resolver-rules=EXCLUDE localhost, EXCLUDE 127.0.0.1, MAP * ~NOTFOUND',
        '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      ],
    })
    const version = await browser.version()
    console.log('Offline browser:', version)
    if (process.env.WS_EXPECTED_BROWSER) assert.equal(version.split('/')[1], process.env.WS_EXPECTED_BROWSER)
    const worker = await browser.waitForTarget(
      target => target.type() === 'service_worker' && /^chrome-extension:\/\/[a-p]{32}\/backgroundScripts\.js$/.test(target.url()),
      { timeout: 60000 },
    )
    const workerUrl = new URL(worker.url())
    const origin = `${workerUrl.protocol}//${workerUrl.host}`
    const page = await browser.newPage()
    await page.goto(`${origin}/popup.html`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForFunction(() => document.getElementById('app-container')?.childElementCount > 0, { timeout: 45000 })
    const manifest = await page.evaluate(() => ({
      version: chrome.runtime.getManifest().version,
      mv: chrome.runtime.getManifest().manifest_version,
      proxy: !!chrome.proxy?.settings,
      webrtc: !!chrome.privacy?.network?.webRTCIPHandlingPolicy,
      dnr: !!chrome.declarativeNetRequest,
    }))
    assert.equal(manifest.version, process.env.WS_EXPECTED_VERSION)
    assert.equal(manifest.mv, 3)
    assert.equal(manifest.proxy && manifest.webrtc && manifest.dnr, true)
    await retry(async () => (await page.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({ type: 'chromex.fetch_state', portName: 'WS_BROWSER_EXTENSION_STORE' })
      return !!result && typeof result.payload === 'object' && result.payload !== null && result.payload.workingApi === 'windscribe.com'
    })), 'initial production Redux state')
    await checkScriptlet(browser, page, retry)
    const rules = await page.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())
    assert.ok(rules.includes('ublock-filters') && rules.includes('easyprivacy'))
    const dnr = await page.evaluate(() => chrome.declarativeNetRequest.testMatchOutcome({
      url: 'https://amazonaws.com/beacon', type: 'xmlhttprequest', initiator: 'https://www.tradingview.com',
    }))
    assert.ok(dnr.matchedRules.some(rule => rule.rulesetId === 'easyprivacy'))
    // Seed a protected preference in this profile. A reconnect and worker
    // restart must preserve both Chromium's effective policy and Redux state.
    await page.evaluate(async () => {
      await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'disable_non_proxied_udp' })
      const reply = await chrome.runtime.sendMessage({ type: 'chromex.dispatch',
        portName: 'WS_BROWSER_EXTENSION_STORE', payload: { type: 'webRtcEnabled/setWebRtcEnabled', payload: true } })
      if (!reply || reply.error) throw new Error('Failed to seed WebRTC preference')
    })
    await checkTabClosure(browser, page, retry)

    // A stopped extension worker can retain its DevTools target. Observe the
    // actual MV3 running-status transitions instead of relying on target removal.
    let stopped = false
    let restarted = false
    const cdp = await page.createCDPSession()
    cdp.on('ServiceWorker.workerVersionUpdated', event => {
      for (const version of event.versions) {
        if (version.scriptURL !== worker.url()) continue
        if (version.runningStatus === 'stopped') stopped = true
        if (stopped && version.runningStatus === 'running') restarted = true
        if (process.env.WS_SMOKE_DEBUG) console.log('Worker status:', version.runningStatus)
      }
    })
    await cdp.send('ServiceWorker.enable')
    await cdp.send('ServiceWorker.stopAllWorkers')
    await retry(() => stopped, 'service-worker shutdown', 20000)
    const wokeWithSnapshot = await page.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({ type: 'chromex.fetch_state', portName: 'WS_BROWSER_EXTENSION_STORE' })
      return result?.payload?.workingApi === 'windscribe.com'
    })
    assert.equal(wokeWithSnapshot, true, 'the first request to the cold worker must receive its snapshot')
    await retry(() => restarted, 'service-worker reactivation', 30000)
    await checkProxy(browser, page, tls, retry)
    const protectedAfterReconnect = await page.evaluate(async () => {
      const policy = await chrome.privacy.network.webRTCIPHandlingPolicy.get({})
      const state = await chrome.runtime.sendMessage({ type: 'chromex.fetch_state', portName: 'WS_BROWSER_EXTENSION_STORE' })
      return policy.value === 'disable_non_proxied_udp' && state.payload.webRtcEnabled === true
    })
    assert.equal(protectedAfterReconnect, true)
    console.log(`Offline MV3 ${manifest.version} passed fetch/filtering, tab closure, cold snapshot, offscreen recreation, stalled and rejected probes, IP fallback, three authenticated loopback routes, disconnect/reconnect and WebRTC checks`)
  } finally {
    if (browser) await browser.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch(err => { console.error('Offline extension smoke failed:', err.message); process.exitCode = 1 })
