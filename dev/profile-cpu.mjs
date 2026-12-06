// Finds where the main thread spends its time while the game runs, using Chrome's sampling profiler.
//
// Usage: node dev/profile-cpu.mjs [--cpu=4] [--seconds=8] [--top=25] [--desktop] [--dev]
//
// Uses a production build (not minified, so names stay readable); --dev uses the slower Vite dev server.
// Runs the real game loop (walking forward) with the phone viewport, touch and the game's own mobile
// settings (--desktop uses a desktop window instead), with Chrome's CPU throttling at --cpu. Prints the
// functions with the most SELF time (time in the function itself, not in what it calls), and the same
// grouped by source file, as a share of the busy time. Sampling every 0.2 ms adds some overhead, so use
// the shares, not the absolute milliseconds.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveGame } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const cpu = Number(option('cpu', '4'))
const seconds = Number(option('seconds', '8'))
const top = Number(option('top', '25'))
const desktop = args.includes('--desktop')
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }

const root = resolve(fileURLToPath(import.meta.url), '../..')
const game = await serveGame(root, { prod: !args.includes('--dev') })
const profile = mkdtempSync(resolve(tmpdir(), 'p2-chrome-'))
const port = 9300 + Math.floor(Math.random() * 500)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let chrome

try {
  chrome = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' })
  let tabs
  for (let i = 0; i < 50 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() } catch { await sleep(200) } }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok) => { ws.onopen = ok })
  let id = 0
  const pending = new Map(), errors = []
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const { ok, no } = pending.get(m.id); pending.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result) }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  }
  const send = (method, params = {}) => new Promise((ok, no) => { pending.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })) })
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }

  await send('Page.enable'); await send('Runtime.enable')
  if (desktop) await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
  else {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  }
  await send('Page.navigate', { url: game.url })
  for (let i = 0; i < 300 && !(await ev('typeof window.__menu === "object"')); i++) await sleep(200)
  if (!(await ev('typeof window.__menu === "object"'))) throw new Error(`The game did not start. ${errors.join(' | ')}`)
  let last = -1, stable = 0
  for (let i = 0; i < 400 && stable < 6; i++) {
    const [chunks, queued, inflight] = await ev('[window.__world.chunks.size, window.__world.queue.length, window.__world.pending?.size ?? 0]')
    stable = chunks > 10 && queued === 0 && inflight === 0 && chunks === last ? stable + 1 : 0
    last = chunks
    await sleep(300)
  }
  await ev(`(() => { document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' }); window.__menu.open = false; window.__controls.paused = false; window.__player.reset(); window.__controls.keys.add('KeyW') })()`)
  // A real player presses or taps something before anything else, and audio.js builds its audio context on
  // that first input event. Without it, the first zombie groan creates the context in the middle of a frame,
  // which is a cost no player pays. A harmless key (Shift) stands in for that first input; --no-gesture skips it.
  if (!args.includes('--no-gesture')) {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 })
    await sleep(800)
  }
  await send('Emulation.setCPUThrottlingRate', { rate: cpu })
  await sleep(2500)

  await send('Profiler.enable')
  await send('Profiler.setSamplingInterval', { interval: 200 })
  const f0 = await ev('window.__renderer.info.render.frame')
  await send('Profiler.start')
  await sleep(seconds * 1000)
  const { profile: prof } = await send('Profiler.stop')
  const f1 = await ev('window.__renderer.info.render.frame')
  const state = await ev('({ calls: window.__renderer.info.render.calls, triangles: window.__renderer.info.render.triangles, chunks: window.__world.chunks.size, position: window.__player.position.toArray().map(Math.round) })')
  console.log(`state at the end: ${state.calls} draw calls, ${state.triangles} triangles, ${state.chunks} chunks, player at ${state.position}`)
  await send('Emulation.setCPUThrottlingRate', { rate: 1 })
  if (f1 - f0 < seconds * 2) console.log(`WARNING: only ${f1 - f0} frames in ${seconds}s: the page probably reloaded or stalled, so this profile is mostly startup work.
`)

  const byId = new Map(prof.nodes.map((n) => [n.id, n]))
  const self = new Map() // node id -> microseconds
  prof.samples.forEach((nodeId, i) => self.set(nodeId, (self.get(nodeId) ?? 0) + (prof.timeDeltas[i] ?? 0)))
  const label = (n) => {
    const { functionName, url, lineNumber } = n.callFrame
    const file = url.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '').replace(/^\/node_modules\/\.vite\/deps\//, 'dep:') || '(native)'
    return `${functionName || '(anonymous)'}  ${file}:${lineNumber + 1}`
  }
  const byFn = new Map(), byFile = new Map()
  let idle = 0, total = 0
  for (const [nodeId, us] of self) {
    const n = byId.get(nodeId)
    const name = n.callFrame.functionName
    total += us
    if (name === '(idle)') { idle += us; continue }
    byFn.set(label(n), (byFn.get(label(n)) ?? 0) + us)
    const file = label(n).split('  ')[1].replace(/:\d+$/, '')
    byFile.set(file, (byFile.get(file) ?? 0) + us)
  }
  // Inclusive time: each sample counts once for every distinct function on its call stack.
  const parent = new Map()
  for (const n of prof.nodes) for (const child of n.children ?? []) parent.set(child, n.id)
  const inclusive = new Map()
  for (const [nodeId, us] of self) {
    const seen = new Set()
    for (let current = nodeId; current !== undefined; current = parent.get(current)) {
      const n = byId.get(current)
      if (n.callFrame.functionName === '(idle)') break
      const key = label(n)
      if (seen.has(key)) continue
      seen.add(key)
      inclusive.set(key, (inclusive.get(key) ?? 0) + us)
    }
  }
  const busy = total - idle
  const frames = Math.max(1, f1 - f0)
  console.log(`${desktop ? 'desktop' : 'phone viewport'}, CPU throttle ${cpu}x, ${seconds}s, ${frames} frames (${(frames / seconds).toFixed(0)} fps)`)
  console.log(`busy ${(busy / 1000 / frames).toFixed(1)} ms per frame, idle ${(100 * idle / total).toFixed(0)}% of the time (the sampler itself costs some of this)\n`)
  const rows = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n)
  console.log('Top functions by self time:')
  for (const [name, us] of rows(byFn, top)) console.log(`  ${(100 * us / busy).toFixed(1).padStart(5)}%  ${(us / 1000 / frames).toFixed(2).padStart(6)} ms/frame  ${name}`)
  console.log('\nTop functions by INCLUSIVE time (the function plus everything it calls, so the shares overlap):')
  for (const [name, us] of rows(inclusive, Number(option('inclusive', '40')))) {
    if (!name.startsWith('(')) console.log(`  ${(100 * us / busy).toFixed(1).padStart(5)}%  ${(us / 1000 / frames).toFixed(2).padStart(6)} ms/frame  ${name}`)
  }
  console.log('\nBy file:')
  for (const [name, us] of rows(byFile, 12)) console.log(`  ${(100 * us / busy).toFixed(1).padStart(5)}%  ${(us / 1000 / frames).toFixed(2).padStart(6)} ms/frame  ${name}`)
  if (errors.length) console.log(`\nPage errors: ${[...new Set(errors)].slice(0, 4).join(' | ')}`)
  ws.close()
} finally {
  chrome?.kill()
  await game.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
