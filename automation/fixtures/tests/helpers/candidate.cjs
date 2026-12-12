const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const assert = require('node:assert/strict')

// Exercise the prepared candidate in /work. Never import code from the
// unpatched source tree containing the release controls.
function load(file, globals) {
  const source = fs.readFileSync('src/' + file + '.ts', 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  vm.runInNewContext(js, { exports, URL, atob, AbortController, Error, TypeError, ...globals }, { filename: file })
  return exports
}

function clock() {
  const timers = new Map()
  return {
    setTimeout(fn, ms) { timers.set(fn, ms); return fn },
    clearTimeout(id) { timers.delete(id) },
    fire(ms) {
      const entry = [...timers].find(([, delay]) => delay === ms)
      assert.ok(entry, 'no deadline at ' + ms)
      timers.delete(entry[0])
      entry[0]()
    },
    check() { assert.equal(timers.size, 0, 'timer leaked') },
  }
}

module.exports = { load, clock }
