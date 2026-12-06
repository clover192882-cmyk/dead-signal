// Measures what a frame costs, at three fixed viewpoints, so a rendering change can be judged by numbers.
//
// Usage: node dev/bench.mjs [--save=name] [--compare=name] [--size=1280x720] [--frames=40] [--software]
//
// Starts its own Vite server and a headless Chrome with a temporary profile. By default Chrome uses the
// real GPU (the report prints which GPU it got: a "SwiftShader" or "Microsoft Basic Render" name means
// software rendering, and the numbers then say nothing about a real GPU). --software forces software
// rendering, which only helps to check that nothing breaks.
//
// For each viewpoint the game loop is stopped and the scene is drawn --frames times; each draw is
// followed by a one-pixel readback, which waits for the GPU, so the time includes the GPU work (gl.finish()
// does not wait in Chrome). The median is reported. Results are saved
// in the OS temp folder as p2-bench-<name>.json; --compare=<name> prints the difference to a saved run.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const [width, height] = option('size', '1280x720').split('x').map(Number)
const frames = Number(option('frames', '40'))
const save = option('save', null)
const compare = option('compare', null)
const software = args.includes('--software')
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }

// Eye position (x, y, z), yaw and pitch in radians. The street view looks along the avenue from the spawn.
const VIEWS = {
  street: [0, 24, 14, 0, 0],
  sky: [0, 24, 14, 0, 1.0],
  ground: [0, 24, 14, 0, -1.2],
}

const root = resolve(fileURLToPath(import.meta.url), '../..')
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } })
const profile = mkdtempSync(join(tmpdir(), 'p2-chrome-'))
const port = 9300 + Math.floor(Math.random() * 500)
let chrome

try {
  await server.listen()
  const url = server.resolvedUrls.local[0]
  const flags = software ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--ignore-gpu-blocklist']
  chrome = spawn(CHROME, ['--headless=new', ...flags, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' })

  let tabs
  for (let i = 0; i < 50 && !tabs; i++) {
    try { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() } catch { await new Promise((r) => setTimeout(r, 200)) }
  }
  const tab = tabs?.find((t) => t.type === 'page')
  if (!tab) throw new Error('Could not reach headless Chrome')
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('WebSocket failed')) })
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) { const { ok, no } = pending.get(msg.id); pending.delete(msg.id); msg.error ? no(new Error(msg.error.message)) : ok(msg.result) }
  }
  const send = (method, params = {}) => new Promise((ok, no) => { pending.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const errors = []
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
  })
  await send('Page.navigate', { url })
  for (let i = 0; i < 300; i++) { if (await evaluate('!!window.__world && !!window.__renderer')) break; await sleep(200) }
  if (!(await evaluate('!!window.__world'))) throw new Error(`The game did not start. ${errors.join(' | ')}`)

  // Wait until the world has finished loading its chunks.
  // The queue is empty before the first frame has filled it, so wait for chunks to exist as well, and
  // for the count to stop growing (workers are still meshing chunks that have left the queue).
  let last = -1, stable = 0
  for (let i = 0; i < 400 && stable < 6; i++) {
    const [chunks, queued, pending] = await evaluate('[window.__world.chunks.size, window.__world.queue.length, window.__world.pending?.size ?? 0]')
    stable = chunks > 20 && queued === 0 && pending === 0 && chunks === last ? stable + 1 : 0
    last = chunks
    await sleep(300)
  }
  if (stable < 6) throw new Error('The world did not finish loading (chunks: ' + last + ')')

  const gpu = await evaluate(`(() => { const gl = window.__renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown' })()`)
  // Stop the game loop and fix the resolution, so every run measures the same pixels.
  await evaluate(`(() => { window.__renderer.setAnimationLoop(null); window.__resolution?.setEnabled?.(false); window.__renderer.setPixelRatio(1); window.__renderer.setSize(${width}, ${height}) })()`)

  const results = {}
  for (const [name, [x, y, z, yaw, pitch]] of Object.entries(VIEWS)) {
    results[name] = await evaluate(`(() => {
      const r = window.__renderer, gl = r.getContext(), cam = window.__camera, player = window.__player
      // The game loop is stopped, so nothing moves the player: place it so the eye is at (x, y, z).
      player.thirdPerson = false; player.velocity.set(0, 0, 0); player.yaw = ${yaw}; player.pitch = ${pitch}
      player.position.set(${x} + Math.sin(${yaw}) * 0.2, ${y} - 1.62, ${z} + Math.cos(${yaw}) * 0.2)
      player.stopMotion()
      player.update(0.016)
      window.__world.update(cam, 0.016); window.__world.updateOcclusion(cam)
      // gl.finish() does not wait for the GPU in Chrome (it returned in 0.5 ms at every resolution), so each
      // draw is followed by reading one pixel back, which cannot return until the GPU has drawn the frame.
      const px = new Uint8Array(4), w = r.domElement.width, h = r.domElement.height
      const draw = () => { r.render(window.__scene, cam); gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
      for (let i = 0; i < 6; i++) draw()
      const times = []
      for (let i = 0; i < ${frames}; i++) {
        const t = performance.now()
        draw()
        times.push(performance.now() - t)
      }
      times.sort((a, b) => a - b)
      const info = r.info.render
      return { chunks: window.__world.chunks.size, medianMs: +times[times.length >> 1].toFixed(2), p90Ms: +times[Math.floor(times.length * 0.9)].toFixed(2), calls: info.calls, triangles: info.triangles }
    })()`)
  }

  const run = { gpu, size: [width, height], frames, results }
  console.log(`GPU: ${gpu}${/swiftshader|basic render|llvmpipe/i.test(gpu) ? '   (SOFTWARE rendering: the numbers are not a real GPU)' : ''}`)
  console.log(`${width}x${height}, median of ${frames} draws, GPU drained after each`)
  const before = compare && existsSync(join(tmpdir(), `p2-bench-${compare}.json`)) ? JSON.parse(readFileSync(join(tmpdir(), `p2-bench-${compare}.json`), 'utf8')) : null
  if (compare && !before) console.log(`(no saved run named "${compare}")`)
  for (const [name, r] of Object.entries(results)) {
    const old = before?.results?.[name]
    const delta = old ? `   was ${old.medianMs} ms (${r.medianMs >= old.medianMs ? '+' : ''}${(((r.medianMs - old.medianMs) / old.medianMs) * 100).toFixed(0)}%)` : ''
    console.log(`  ${name.padEnd(7)} ${String(r.medianMs).padStart(7)} ms   p90 ${String(r.p90Ms).padStart(7)} ms   ${r.calls} calls  ${r.triangles} tris  ${r.chunks} chunks${delta}`)
  }
  if (errors.length) console.log(`Page errors: ${[...new Set(errors)].slice(0, 5).join(' | ')}`)
  if (save) { writeFileSync(join(tmpdir(), `p2-bench-${save}.json`), JSON.stringify(run, null, 2)); console.log(`Saved as p2-bench-${save}.json in ${tmpdir()}`) }
  ws.close()
} finally {
  chrome?.kill()
  await server.close()
  await new Promise((r) => setTimeout(r, 500))
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
