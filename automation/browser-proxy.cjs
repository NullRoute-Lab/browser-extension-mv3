// Exercise Windscribe's actual PAC and 407 responder using two loopback HTTPS
// proxies. Every CONNECT tunnel terminates at the fixture's own HTTPS origin.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { X509Certificate, createHash } = require('node:crypto')
const fs = require('node:fs')
const https = require('node:https')
const net = require('node:net')
const path = require('node:path')

function certificate(dir) {
  const key = path.join(dir, 'proxy.key')
  const cert = path.join(dir, 'proxy.crt')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=runtime-fixture.test', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const tls = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) }
  const spki = new X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })
  return { tls, pin: createHash('sha256').update(spki).digest('base64') }
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server.address().port
}

async function checkProxy(browser, popup, tls, retry) {
  let phase
  let address
  const requests = []
  const origin = https.createServer(tls, (req, res) => {
    const host = req.headers.host
    if (host === 'nosslscribe.com') {
      requests.push('probe')
      if (phase === 'first') return // Leave headers pending until the worker aborts.
      if (phase === 'second') return req.socket.destroy()
      return res.end('not an IP address')
    }
    if (host === 'checkip.windscribe.com') {
      requests.push('primary')
      if (phase === 'second') return res.writeHead(503).end()
      return res.end(address)
    }
    if (host === 'checkip.cdn8088.com') {
      requests.push('backup')
      return res.end(address)
    }
    res.writeHead(404).end()
  })
  const servers = [origin]
  const sockets = new Set()
  const originPort = await listen(origin)
  const credentials = 'Basic ' + Buffer.from('fixture:loopback').toString('base64')
  const page = await browser.newPage()
  const dispatch = (type, payload) => popup.evaluate(async (type, payload) => {
    const reply = await chrome.runtime.sendMessage({
      type: 'chromex.dispatch', portName: 'WS_BROWSER_EXTENSION_STORE', payload: { type, payload },
    })
    if (!reply || reply.error) throw new Error('Fixture state dispatch failed for ' + type)
  }, type, payload)
  try {
    // The container has only loopback. Model an online extension session so
    // connect() actually attempts the two reachable local proxy endpoints.
    await dispatch('isOnline/setIsOnline', true)
    await dispatch('session/replaceSession', { traffic_max: 1000000, traffic_used: 0, status: 1 })
    await dispatch('serverCredentials/setServerCredentials', {
      username: Buffer.from('fixture').toString('base64'), password: Buffer.from('loopback').toString('base64'),
    })
    await dispatch('allowlist/addDomains', [{
      domain: 'direct-fixture.test', allowDirectConnections: true, includeAllSubdomains: true,
    }])
    const disconnect = async () => {
      await popup.evaluate(() => chrome.runtime.sendMessage({ what: 'disconnectProxy' }))
      await retry(() => popup.evaluate(async () => (await chrome.proxy.settings.get({})).value.mode === 'direct'), 'proxy disconnect')
    }
    // A discarded offscreen document must be recreated on demand.
    await popup.evaluate(() => chrome.offscreen.closeDocument())
    for (const route of ['first', 'second', 'reconnect']) {
      phase = route
      address = { first: '192.0.2.1', second: '192.0.2.2', reconnect: '192.0.2.3' }[route]
      requests.length = 0
      const proxy = https.createServer(tls, (req, res) => {
        if (req.headers['proxy-authorization'] !== credentials) {
          res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="fixture"' }).end()
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(route)
      })
      let authenticatedTunnels = 0
      proxy.on('connect', (req, socket, head) => {
        // Chromium can close a challenged tunnel before reading its 407.
        socket.on('error', err => {
          if (err.code !== 'ECONNRESET' && err.code !== 'EPIPE') throw err
        })
        if (req.headers['proxy-authorization'] !== credentials) {
          socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="fixture"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
          return
        }
        authenticatedTunnels++
        const upstream = net.connect(originPort, '127.0.0.1', () => {
          socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
          if (head.length) upstream.write(head)
          socket.pipe(upstream).pipe(socket)
        })
        sockets.add(socket)
        socket.on('error', () => upstream.destroy())
        upstream.on('error', () => socket.destroy())
        socket.once('close', () => { sockets.delete(socket); upstream.destroy() })
      })
      servers.push(proxy)
      const port = await listen(proxy)
      await dispatch('proxyPort/setProxyPort', port)
      await popup.evaluate(() => chrome.runtime.sendMessage({ what: 'connectProxy', hosts: [{ hostname: '127.0.0.1' }] }))
      await retry(() => popup.evaluate(async port => {
        const setting = (await chrome.proxy.settings.get({})).value
        return setting.mode === 'pac_script' && setting.pacScript.data.includes('HTTPS 127.0.0.1:' + port + ';')
      }, port), 'extension PAC for ' + route)
      await retry(() => popup.evaluate(async expected => {
        const state = await chrome.runtime.sendMessage({ type: 'chromex.fetch_state', portName: 'WS_BROWSER_EXTENSION_STORE' })
        return state.payload.proxy.status === 'on' && state.payload.proxy.currentIp === expected
      }, address), 'verified fixture proxy ' + route, 15000)
      assert.deepEqual(requests, route === 'second' ? ['probe', 'primary', 'backup'] : ['probe', 'primary'])
      await page.goto('http://runtime-route.test/' + route)
      assert.equal(await page.evaluate(() => document.body.innerText.trim()), route)
      await retry(() => authenticatedTunnels > 0, 'authenticated CONNECT through ' + route)
      if (route === 'first') {
        // Only a proxied HTTP request can return the synthetic route name.
        // Direct names cannot resolve in this offline profile.
        for (const host of ['direct-fixture.test', 'sub.direct-fixture.test']) {
          await assert.rejects(page.goto('http://' + host + '/'), /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/)
        }
      }
      if (route === 'second') await disconnect()
    }
    await disconnect()
  } finally {
    await page.close()
    for (const socket of sockets) socket.destroy()
    for (const server of servers) { server.closeAllConnections(); server.close() }
  }
}

module.exports = { certificate, checkProxy }
