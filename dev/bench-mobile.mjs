// Approximates how the game runs on a phone, as far as a desktop can.
//
// Usage: node dev/bench-mobile.mjs [--cpu=1,4,6] [--seconds=8] [--ratios=0.5,0.75,1,1.5]
//
// What it can measure:
//   CPU   the real game loop runs for --seconds with the phone viewport (390x844, touch, the game's own
//         mobile settings) and Chrome's CPU throttling at each --cpu rate (4 is about a mid-range phone).
//         Reports frames per second and, per frame, the main-thread time split into script, layout and
//         style, so a slow DOM or script is visible.
//   GPU   a phone GPU cannot be throttled from here. Instead the scene is drawn at several render
//         resolutions waiting for the GPU after each draw, and the cost is reported per megapixel. A phone
//         GPU is some factor slower than this machine's; multiply by that factor to estimate.
// It does not measure a real phone, thermal throttling, memory pressure or touch input.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const cpuRates = option('cpu', '1,4,6').split(',').map(Number)
const seconds = Number(option('seconds', '8'))
const ratios = option('ratios', '0.5,0.75,1,1.5').split(',').map(Number)
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }
const W = 390, H = 844

const root = resolve(fileURLToPath(import.meta.url), '../..')
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } })
const profile = mkdtempSync(resolve(tmpdir(), 'p2-chrome-'))
const port = 9300 + Math.floor(Math.random() * 500)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let chrome

try {
  await server.listen()
  chrome = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' })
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
  // The game decides "mobile" once, at load, from touch support, so the emulation comes first.
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 3, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Page.navigate', { url: server.resolvedUrls.local[0] })
  for (let i = 0; i < 300 && !(await ev('typeof window.__menu === "object"')); i++) await sleep(200)
  if (!(await ev('typeof window.__menu === "object"'))) throw new Error(`The game did not start. ${errors.join(' | ')}`)

  // Let the world finish loading, then take the start menu out of the way so the full game loop runs.
  let last = -1, stable = 0
  for (let i = 0; i < 400 && stable < 6; i++) {
    const [chunks, queued, inflight] = await ev('[window.__world.chunks.size, window.__world.queue.length, window.__world.pending?.size ?? 0]')
    stable = chunks > 10 && queued === 0 && inflight === 0 && chunks === last ? stable + 1 : 0
    last = chunks
    await sleep(300)
  }
  const info = await ev(`(() => {
    const gl = window.__renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info')
    document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' })
    window.__menu.open = false
    window.__controls.paused = false
    return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown', mobile: navigator.maxTouchPoints > 0, viewRadius: window.__world.viewRadius,
      ratio: window.__renderer.getPixelRatio(), size: [window.__renderer.domElement.width, window.__renderer.domElement.height],
      floatTargets: !!window.__renderer.extensions.has('EXT_color_buffer_float'), halfFloatTargets: !!(window.__renderer.extensions.has('EXT_color_buffer_half_float') || window.__renderer.extensions.has('EXT_color_buffer_float')),
      timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') }
  })()`)
  console.log(`GPU: ${info.gpu}`)
  console.log(`mobile path: ${info.mobile}, view radius ${info.viewRadius} chunks, pixel ratio ${info.ratio} -> ${info.size.join('x')} (${(info.size[0] * info.size[1] / 1e6).toFixed(2)} MP)`)
  console.log(`float render targets: ${info.floatTargets}, half-float: ${info.halfFloatTargets}, GPU timer queries: ${info.timerQuery}`)

  console.log(`\nCPU: real game loop, ${seconds}s per rate, walking forward`)
  console.log('rate   fps    script/frame  layout/frame  style/frame  other/frame   pixel ratio')
  for (const rate of cpuRates) {
    await send('Emulation.setCPUThrottlingRate', { rate })
    await ev(`(() => { window.__player.reset(); window.__controls.keys.add('KeyW') })()`)
    await sleep(2500) // let the throttle, the resolution controller and the chunk streaming settle
    const m0 = await metrics(), f0 = await ev('window.__renderer.info.render.frame')
    await sleep(seconds * 1000)
    const m1 = await metrics(), f1 = await ev('window.__renderer.info.render.frame')
    const frames = Math.max(1, f1 - f0)
    const per = (key) => ((m1[key] - m0[key]) / frames) * 1000
    const task = per('TaskDuration'), script = per('ScriptDuration'), layout = per('LayoutDuration'), style = per('RecalcStyleDuration')
    const ratio = await ev('window.__resolution.ratio')
    console.log(`${String(rate + 'x').padEnd(6)} ${(frames / seconds).toFixed(0).padStart(4)}   ${script.toFixed(2).padStart(8)} ms  ${layout.toFixed(2).padStart(9)} ms  ${style.toFixed(2).padStart(8)} ms  ${Math.max(0, task - script - layout - style).toFixed(2).padStart(8)} ms   ${ratio.toFixed(2)}`)
  }
  await send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await ev(`window.__controls.keys.delete('KeyW')`)

  console.log('\nGPU: the street view drawn at several render resolutions, GPU drained after each draw')
  console.log('ratio   pixels      median     p90     ms per megapixel')
  await ev(`(() => {
    window.__renderer.setAnimationLoop(null)
    window.__resolution?.setEnabled?.(false)
    const p = window.__player, cam = window.__camera
    p.thirdPerson = false; p.velocity.set(0, 0, 0); p.yaw = 0; p.pitch = 0
    p.position.set(0 + Math.sin(0) * 0.2, 24 - 1.62, 14 + Math.cos(0) * 0.2)
    p.stopMotion(); p.update(0.016)
    window.__world.update(cam, 0.016); window.__world.updateOcclusion(cam)
  })()`)
  for (const ratio of ratios) {
    const r = await ev(`(() => {
      const r = window.__renderer, gl = r.getContext(), cam = window.__camera
      r.setPixelRatio(${ratio}); r.setSize(${W}, ${H})
      // A one-pixel readback waits for the GPU; gl.finish() does not in Chrome.
      const px = new Uint8Array(4), w = r.domElement.width, h = r.domElement.height
      const draw = () => { r.render(window.__scene, cam); gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
      for (let i = 0; i < 6; i++) draw()
      const times = []
      for (let i = 0; i < 40; i++) { const t = performance.now(); draw(); times.push(performance.now() - t) }
      times.sort((a, b) => a - b)
      return { pixels: r.domElement.width * r.domElement.height, median: times[20], p90: times[36], calls: r.info.render.calls, tris: r.info.render.triangles }
    })()`)
    console.log(`${String(ratio).padEnd(6)} ${String(r.pixels).padStart(8)}   ${r.median.toFixed(2).padStart(6)} ms ${r.p90.toFixed(2).padStart(6)} ms   ${(r.median / (r.pixels / 1e6)).toFixed(2).padStart(6)}      (${r.calls} calls, ${r.tris} tris)`)
  }
  if (errors.length) console.log(`\nPage errors: ${[...new Set(errors)].slice(0, 4).join(' | ')}`)
  ws.close()
} finally {
  chrome?.kill()
  await server.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
