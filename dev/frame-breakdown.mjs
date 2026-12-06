// Splits the main-thread time of a game frame into its parts, at a chosen CPU slowdown.
//
// Usage: node dev/frame-breakdown.mjs [--cpu=1,4] [--seconds=8] [--dev] [--desktop]
//
// Runs the real game loop (walking forward) with the phone viewport, touch and the game's own mobile settings
// (--desktop: a desktop window), against a production build (--dev: the Vite dev server, which is slower).
// Every part of the loop that main.js calls through a window.__ handle is wrapped with a timer: controls,
// player, survival, zombies, combat, rescue, save, ui, world.update, world.updateOcclusion and renderer.render
// (three's scene walk and all the GL calls). "unmeasured" is the rest of the frame: the sky and profiler
// updates, the frame pacer, requestAnimationFrame itself, garbage collection, layout and style.
// Times are CPU milliseconds on the main thread: GPU work is not in them (see bench.mjs for that).
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveGame } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const rates = option('cpu', '1,4').split(',').map(Number)
const seconds = Number(option('seconds', '8'))
const desktop = args.includes('--desktop')
const prod = !args.includes('--dev')
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }

const root = resolve(fileURLToPath(import.meta.url), '../..')
const game = await serveGame(root, { prod })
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
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))

  await send('Page.enable'); await send('Runtime.enable'); await send('Performance.enable')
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
  // Wrap each part of the frame with a timer.
  await ev(`(() => {
    const acc = window.__acc = {}
    const wrap = (label, object, method) => {
      if (!object || typeof object[method] !== 'function') return
      const original = object[method].bind(object)
      acc[label] = 0
      object[method] = (...a) => { const t = performance.now(); const r = original(...a); acc[label] += performance.now() - t; return r }
    }
    { const r = window.__resolution, end = r.end.bind(r); acc['resolution.begin/end'] ??= 0; r.end = (...a) => { const t = performance.now(); const x = end(...a); acc['resolution.begin/end'] += performance.now() - t; return x } }
    wrap('controls', window.__controls, 'update'); wrap('player', window.__player, 'update'); wrap('survival', window.__survival, 'update')
    wrap('zombies', window.__zombies, 'update'); wrap('combat', window.__combat, 'update'); wrap('rescue', window.__rescue, 'update')
    wrap('save', window.__save, 'update'); wrap('ui', window.__ui, 'update')
    wrap('world.update', window.__world, 'update'); wrap('world.occlusion', window.__world, 'updateOcclusion')
    wrap('renderer.render', window.__renderer, 'render')
    wrap('pacer.ready', window.__pacer, 'ready'); wrap('pacer.frameDone', window.__pacer, 'frameDone')
    wrap('resolution.begin/end', window.__resolution, 'begin'); wrap('resolution.update', window.__resolution, 'update')
    document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' })
    window.__menu.open = false; window.__controls.paused = false; window.__player.reset(); window.__controls.keys.add('KeyW')
    ${args.includes('--noui') ? 'window.__ui.update = () => {}' : ''} // --noui: skip ui.update, to see what its DOM writes cost
  })()`)
  const info = await ev(`({ size: [window.__renderer.domElement.width, window.__renderer.domElement.height], viewRadius: window.__world.viewRadius, mobile: navigator.maxTouchPoints > 0 })`)
  console.log(`${prod ? 'production build' : 'dev server'}, ${desktop ? 'desktop window' : 'phone viewport'}, canvas ${info.size.join('x')}, view radius ${info.viewRadius}, mobile path ${info.mobile}`)

  // A real player gives the game an input before anything else, and audio.js builds its audio context on that
  // first input. Without one, every zombie groan retries creating it, a cost no player pays (--no-gesture skips this).
  if (!args.includes('--no-gesture')) {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 })
    await sleep(800)
  }
  for (const rate of rates) {
    await send('Emulation.setCPUThrottlingRate', { rate })
    await sleep(2500)
    await ev(`for (const k in window.__acc) window.__acc[k] = 0`)
    const m0 = await metrics(), f0 = await ev('window.__renderer.info.render.frame')
    await sleep(seconds * 1000)
    const m1 = await metrics(), f1 = await ev('window.__renderer.info.render.frame')
    const acc = await ev('window.__acc')
    const frames = Math.max(1, f1 - f0)
    const perFrame = (ms) => ms / frames
    const task = ((m1.TaskDuration - m0.TaskDuration) * 1000) / frames
    const jsMs = ((m1.ScriptDuration - m0.ScriptDuration) * 1000) / frames, layoutMs = ((m1.LayoutDuration - m0.LayoutDuration) * 1000) / frames, styleMs = ((m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000) / frames
    const rows = Object.entries(acc).map(([k, v]) => [k, perFrame(v)]).sort((a, b) => b[1] - a[1])
    const measured = rows.reduce((s, [, v]) => s + v, 0)
    console.log(`\nCPU throttle ${rate}x: ${(frames / seconds).toFixed(0)} fps, main thread busy ${task.toFixed(1)} ms per frame (÷${rate} = ${(task / rate).toFixed(1)} ms on an unthrottled core)`)
    console.log('  part                ms/frame   share   unthrottled-equivalent')
    for (const [k, v] of rows) if (v > 0.005) console.log(`  ${k.padEnd(18)} ${v.toFixed(2).padStart(8)}  ${(100 * v / task).toFixed(0).padStart(5)}%   ${(v / rate).toFixed(2).padStart(6)} ms`)
    console.log(`  ${'unmeasured'.padEnd(18)} ${(task - measured).toFixed(2).padStart(8)}  ${(100 * (task - measured) / task).toFixed(0).padStart(5)}%   ${((task - measured) / rate).toFixed(2).padStart(6)} ms`)
    console.log(`  of the whole frame: JavaScript ${jsMs.toFixed(2)} ms, layout ${layoutMs.toFixed(2)} ms, style ${styleMs.toFixed(2)} ms, everything else (GL calls inside the browser, compositing, GC) ${(task - jsMs - layoutMs - styleMs).toFixed(2)} ms`)
  }
  await send('Emulation.setCPUThrottlingRate', { rate: 1 })
  if (errors.length) console.log(`\nPage errors: ${[...new Set(errors)].slice(0, 4).join(' | ')}`)
  ws.close()
} finally {
  chrome?.kill()
  await game.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
