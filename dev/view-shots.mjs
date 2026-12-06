// Takes screenshots of the world from chosen viewpoints, with the interface hidden, to judge how the sky and
// lighting look.
//
// Usage: node dev/view-shots.mjs [outputFolder] [--size=1280x720] [--views=name:yawDeg:pitchDeg,...] [--at=x,y,z] [--ui]
//
// Default views: sun (looking straight at the sun), away (the opposite way), up, side. Yaw 0 looks along -z
// and turns left as it grows (the same as the player's yaw). The sun's own direction is printed, so a view
// can be aimed at it. --ui keeps the HUD. Uses the real GPU. Output goes to the OS temp folder by default.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveGame } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const outDir = resolve(args.find((a) => !a.startsWith('--')) ?? join(tmpdir(), 'p2-view-shots'))
const [width, height] = option('size', '1280x720').split('x').map(Number)
const at = option('at', '0,24,14').split(',').map(Number)
const keepUi = args.includes('--ui')
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }
mkdirSync(outDir, { recursive: true })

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

  const sun = await ev(`(() => { const s = window.__scene.children.find((o) => o.material && o.material.uniforms && o.material.uniforms.uSunDir); const d = s.material.uniforms.uSunDir.value; return { dir: [d.x, d.y, d.z].map((v) => +v.toFixed(3)), yawDeg: +(Math.atan2(-d.x, -d.z) * 180 / Math.PI).toFixed(1), pitchDeg: +(Math.asin(d.y) * 180 / Math.PI).toFixed(1) } })()`)
  console.log(`sun direction ${sun.dir}  (yaw ${sun.yawDeg} deg, pitch ${sun.pitchDeg} deg)`)
  const views = (option('views', `sun:${sun.yawDeg}:${sun.pitchDeg},away:${sun.yawDeg + 180}:6,up:${sun.yawDeg}:55,side:${sun.yawDeg + 90}:4`)).split(',').map((v) => { const [name, yaw, pitch] = v.split(':'); return { name, yaw: Number(yaw), pitch: Number(pitch) } })

  await ev(`(() => { document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' }); window.__menu.open = false; window.__controls.paused = false; ${keepUi ? '' : "document.querySelectorAll('.hud, pre, .rescue, [class*=\"timer\"]').forEach((el) => { el.style.display = 'none' });"} })()`)
  await ev(`window.__renderer.setAnimationLoop(null); window.__resolution?.setEnabled?.(false); window.__renderer.setPixelRatio(1); window.__renderer.setSize(${width}, ${height})`)
  for (const { name, yaw, pitch } of views) {
    const place = `(() => { const p = window.__player; p.thirdPerson = false; p.velocity.set(0, 0, 0); p.yaw = ${yaw} * Math.PI / 180; p.pitch = ${pitch} * Math.PI / 180; p.position.set(${at[0]} + Math.sin(p.yaw) * 0.2, ${at[1]} - 1.62, ${at[2]} + Math.cos(p.yaw) * 0.2); p.stopMotion(); p.update(0.016); window.__world.update(window.__camera, 0.016); window.__world.updateOcclusion(window.__camera) })()`
    let last = -1, stable = 0
    for (let i = 0; i < 80 && stable < 4; i++) {
      await ev(place)
      const [c, q, pend] = await ev('[window.__world.chunks.size, window.__world.queue.length, window.__world.pending?.size ?? 0]')
      stable = q === 0 && pend === 0 && c === last ? stable + 1 : 0
      last = c
      await sleep(200)
    }
    await ev(`${place}; window.__renderer.render(window.__scene, window.__camera); window.__renderer.getContext().finish()`)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, 'base64'))
    console.log(`saved ${name}.png`)
  }
  if (errors.length) console.log(`Page errors: ${[...new Set(errors)].slice(0, 4).join(' | ')}`)
  console.log(`Screenshots in ${outDir}`)
  ws.close()
} finally {
  chrome?.kill()
  await game.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
