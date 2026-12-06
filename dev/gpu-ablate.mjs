// Finds out what the per-pixel cost of the terrain and sky shaders is made of, by switching parts off one at a
// time and timing the frame with the GPU's own clock.
//
// Usage: node dev/gpu-ablate.mjs [--size=1280x720] [--ratio=2] [--rounds=3]
//
// The game loop is stopped and the street view is drawn at a large render size (so the shader cost dominates and
// the noise is small). Each variant is the real fragment shader with one statement replaced, recompiled, then
// timed with EXT_disjoint_timer_query_webgl2 (the GPU's time for the draw, with no readback or CPU time in it).
// Each measurement is the FASTEST of many draws, because an integrated GPU changes its clock speed during a
// run and a median would mix the fast and slow speeds.
// gl.finish() is NOT used: in Chrome it returns without waiting for the GPU. The numbers are for the GPU in this
// machine; a phone GPU is slower by some factor, but the shares between the parts carry over reasonably.
// A variant whose search text is not found in the shader is reported as such and skipped.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveGame } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const [width, height] = option('size', '1280x720').split('x').map(Number)
const ratio = Number(option('ratio', '2'))
const rounds = Number(option('rounds', '3'))
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }

// Each variant: name, and the replacements [search, replacement] applied to the fragment shader.
const TERRAIN = [
  ['full (as shipped)', []],
  ['no sun/ambient light', [['vec3 colour = texel.rgb * surfaceLight(n);', 'vec3 colour = texel.rgb;']]],
  ['no derivative normal', [['vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));', 'vec3 n = vec3(0.0, 1.0, 0.0);'], ['n *= sign(dot(n, toCamera));', '']]],
  ['no haze colour fetch', [['vec3 horizon = horizonColor(-toCamera / max(dist, 1e-4));', 'vec3 horizon = vec3(0.5);']]],
  ['no haze amount (exp)', [['colour = mix(colour, horizon, hazeAmount(dist, vWorld.y));', '']]],
  ['no edge fog', [['colour = mix(colour, horizon, smoothstep(fogNear, fogFar, vFogDepth));', '']]],
  ['no colour grade', [['gl_FragColor = vec4(grade(colour), uOpacity);', 'gl_FragColor = vec4(colour, uOpacity);']]],
  ['atlas fetch only', [['vec3 colour = texel.rgb * surfaceLight(n);', 'vec3 colour = texel.rgb;'], ['vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));', 'vec3 n = vec3(0.0, 1.0, 0.0);'], ['n *= sign(dot(n, toCamera));', ''],
    ['vec3 horizon = horizonColor(-toCamera / max(dist, 1e-4));', 'vec3 horizon = vec3(0.5);'], ['colour = mix(colour, horizon, hazeAmount(dist, vWorld.y));', ''], ['colour = mix(colour, horizon, smoothstep(fogNear, fogFar, vFogDepth));', ''], ['gl_FragColor = vec4(grade(colour), uOpacity);', 'gl_FragColor = vec4(colour, uOpacity);']]],
]
const SKY = [
  ['full (as shipped)', []],
  ['no clouds (2 fetches)', [['float n = texture2D(uWeatherTex, plane * 0.22).r * 0.65 + texture2D(uWeatherTex, plane * 0.71 + 0.37).r * 0.35;', 'float n = 0.0;']]],
  ['no smoke columns', [['float column = smoothstep(0.58, 0.9, vnoise(vec2(az * 2.4 + sin(uTime * 0.05) * 0.04, 3.1)));', 'float column = 0.0;']]],
  ['no sky fetch', [['vec3 col = texture2D(uSkyViewRadiance, skyViewUv(d)).rgb * uHazeGlow;', 'vec3 col = vec3(0.4);']]],
  ['no grade', [['gl_FragColor = vec4(grade(col), 1.0);', 'gl_FragColor = vec4(col, 1.0);']]],
]

const root = resolve(fileURLToPath(import.meta.url), '../..')
const game = await serveGame(root, { prod: false })
const profile = mkdtempSync(join(tmpdir(), 'p2-chrome-'))
const port = 9300 + Math.floor(Math.random() * 500)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let chrome

try {
  chrome = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' })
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
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: game.url })
  for (let i = 0; i < 300 && !(await ev('typeof window.__menu === "object"')); i++) await sleep(200)
  if (!(await ev('typeof window.__menu === "object"'))) throw new Error(`The game did not start. ${errors.join(' | ')}`)
  let last = -1, stable = 0
  for (let i = 0; i < 400 && stable < 6; i++) {
    const [c, q, p] = await ev('[window.__world.chunks.size, window.__world.queue.length, window.__world.pending?.size ?? 0]')
    stable = c > 10 && q === 0 && p === 0 && c === last ? stable + 1 : 0
    last = c
    await sleep(300)
  }
  const setup = await ev(`(() => {
    const r = window.__renderer, gl = r.getContext(), cam = window.__camera, p = window.__player
    document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' })
    r.setAnimationLoop(null); window.__resolution?.setEnabled?.(false)
    p.thirdPerson = false; p.velocity.set(0, 0, 0); p.yaw = 0; p.pitch = 0.18; p.position.set(0, 24 - 1.62, 14.2); p.stopMotion(); p.update(0.016)
    window.__world.update(cam, 0.016); window.__world.updateOcclusion(cam)
    r.setPixelRatio(${ratio}); r.setSize(${width}, ${height})
    const e = gl.getExtension('WEBGL_debug_renderer_info')
    const sky = window.__scene.children.find((o) => o.material && o.material.uniforms && o.material.uniforms.uSkyViewRadiance && o.geometry.type === 'SphereGeometry')
    window.__skyMaterial = sky.material; window.__skyMesh = sky
    window.__orig = { terrain: window.__world.material.fragmentShader, sky: sky.material.fragmentShader }
    return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown', timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), mp: +(r.domElement.width * r.domElement.height / 1e6).toFixed(2) }
  })()`)
  if (!setup.timer) throw new Error('This browser has no GPU timer query extension (EXT_disjoint_timer_query_webgl2)')
  console.log(`GPU: ${setup.gpu}\nrender size ${setup.mp} megapixels (${width}x${height} at pixel ratio ${ratio}), fastest of ${rounds * 40} GPU-timed draws per measurement\n`)

  const measure = (which, replacements) => ev(`(async () => {
    const r = window.__renderer, gl = r.getContext(), cam = window.__camera, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const material = ${which === 'terrain' ? 'window.__world.material' : 'window.__skyMaterial'}
    let src = window.__orig.${which}
    const missing = []
    for (const [from, to] of ${JSON.stringify(replacements)}) { if (!src.includes(from)) missing.push(from.slice(0, 50)); src = src.replace(from, to) }
    if (missing.length) return { missing }
    material.fragmentShader = src; material.needsUpdate = true
    const sleep = (ms) => new Promise((x) => setTimeout(x, ms))
    for (let i = 0; i < 4; i++) r.render(window.__scene, cam)
    const failed = (r.info.programs ?? []).filter((p) => p.diagnostics && !p.diagnostics.runnable).length
    if (failed) return { error: failed + ' program(s) failed to compile' }
    // This integrated GPU changes its clock speed in the middle of a run (the same shader measured 9.7 ms and
    // 19 ms a few draws apart), so a median mixes the two speeds. The fastest draw out of many is the time at
    // the fast clock, and it repeats from run to run.
    const best = []
    for (let round = 0; round < ${rounds}; round++) {
      const times = []
      for (let i = 0; i < 40; i++) {
        const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); r.render(window.__scene, cam); gl.endQuery(ext.TIME_ELAPSED_EXT)
        for (let k = 0; k < 600 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await sleep(2)
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) times.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
        gl.deleteQuery(q)
      }
      times.sort((a, b) => a - b)
      best.push(times[0])
    }
    material.fragmentShader = window.__orig.${which}; material.needsUpdate = true
    return { ms: Math.min(...best) }
  })()`)

  // Every variant is measured between two measurements of the unchanged shader (the control). The cost of a
  // variant is compared with the average of the control just before and just after it, so a GPU that is
  // warming up, or a clock that drifts, shows up as a control that moves, not as a saving. The spread of the
  // controls is the noise: a difference smaller than that spread means nothing.
  const report = async (title, which, variants) => {
    console.log(title)
    await measure(which, []) // warm-up, thrown away: the first measurement of a run is slow
    const controls = [], rows = []
    controls.push((await measure(which, [])).ms)
    for (const [name, replacements] of variants.slice(1)) {
      const r = await measure(which, replacements)
      const after = (await measure(which, [])).ms
      controls.push(after)
      const before = controls[controls.length - 2]
      if (r.missing) { rows.push(`  ${name.padEnd(26)} SKIPPED: not found in the shader: ${r.missing.join(' | ')}`); continue }
      if (r.error) { rows.push(`  ${name.padEnd(26)} ${r.error}`); continue }
      const control = (before + after) / 2
      rows.push({ name, ms: r.ms, control, saved: control - r.ms, spread: Math.abs(before - after) })
    }
    const lo = Math.min(...controls), hi = Math.max(...controls)
    console.log(`  control (unchanged shader), measured ${controls.length} times: ${controls.map((c) => c.toFixed(2)).join(', ')} ms   noise: ${(hi - lo).toFixed(2)} ms (${(100 * (hi - lo) / lo).toFixed(0)}%)`)
    for (const row of rows) {
      if (typeof row === 'string') { console.log(row); continue }
      const real = Math.abs(row.saved) > Math.max(hi - lo, row.spread) * 1.5
      console.log(`  ${row.name.padEnd(26)} ${row.ms.toFixed(2).padStart(6)} ms vs control ${row.control.toFixed(2).padStart(6)} ms   ${row.saved >= 0 ? 'saves' : 'costs'} ${Math.abs(row.saved).toFixed(2)} ms   ${real ? '(larger than the noise)' : '(within the noise: no measurable difference)'}`)
    }
    console.log()
  }
  await report('TERRAIN fragment shader (whole frame GPU time, sky included):', 'terrain', TERRAIN)
  await report('SKY fragment shader (whole frame GPU time):', 'sky', SKY)
  const split = await ev(`(async () => {
    const r = window.__renderer, gl = r.getContext(), cam = window.__camera, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const sleep = (ms) => new Promise((x) => setTimeout(x, ms))
    const time = async () => { const times = []; for (let i = 0; i < 25; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); r.render(window.__scene, cam); gl.endQuery(ext.TIME_ELAPSED_EXT); for (let k = 0; k < 600 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await sleep(2); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) times.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q) } times.sort((a, b) => a - b); return times[12] }
    for (let i = 0; i < 4; i++) r.render(window.__scene, cam)
    const whole = await time()
    window.__skyMesh.visible = false
    const withoutSky = await time()
    window.__skyMesh.visible = true
    return { whole, withoutSky }
  })()`)
  console.log(`Sky dome on the whole frame: ${split.whole.toFixed(2)} ms with it, ${split.withoutSky.toFixed(2)} ms without (${(100 * (1 - split.withoutSky / split.whole)).toFixed(0)}% of the frame is the sky)`)
  if (errors.length) console.log(`Page errors: ${[...new Set(errors)].slice(0, 3).join(' | ')}`)
  ws.close()
} finally {
  chrome?.kill()
  await game.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
