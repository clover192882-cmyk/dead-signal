// Screenshots the game's interface (HUD, bag, chest panel, death screen) at several window sizes,
// so layout problems are visible without playing.
//
// Usage: node dev/ui-shots.mjs [outputFolder] [--sizes=1920x1080,1280x720,800x600,400x800]
//
// Starts its own Vite server and a headless Chrome with a temporary profile, fills the bag with
// sample items through the game's dev handles (window.__inventory, window.__ui), and closes both.
// Default output goes to the OS temp folder, not the project.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const outDir = resolve(args.find((a) => !a.startsWith('--')) ?? join(tmpdir(), 'p2-ui-shots'))
const sizes = option('sizes', '1920x1080,1280x720,800x600,400x800').split(',').map((s) => s.split('x').map(Number))
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('Chrome not found'); process.exit(1) }
mkdirSync(outDir, { recursive: true })

const root = resolve(fileURLToPath(import.meta.url), '../..')
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } })
const profile = mkdtempSync(join(tmpdir(), 'p2-chrome-'))
const port = 9300 + Math.floor(Math.random() * 500)
let chrome

try {
  await server.listen()
  const url = server.resolvedUrls.local[0]
  chrome = spawn(CHROME, ['--headless=new', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' })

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
  await send('Emulation.setDeviceMetricsOverride', { width: sizes[0][0], height: sizes[0][1], deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })
  for (let i = 0; i < 150; i++) { if (await evaluate('!!window.__ui')) break; await sleep(200) }
  if (!(await evaluate('!!window.__ui'))) throw new Error('The game did not start (window.__ui missing)')
  // The start menu (menu.js) covers the whole screen and freezes the game: take it away, so the HUD and panels show.
  await evaluate(`(() => { document.querySelectorAll('.menu').forEach((el) => { el.style.display = 'none' }); if (window.__menu) window.__menu.open = false; window.__controls.paused = false })()`)
  await sleep(1500)

  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, 'base64'))
  }

  // Sample state: a spread of items, partly used stats, and a chest that is near.
  await evaluate(`(() => {
    const inv = window.__inventory
    for (const [id, n] of [['pistol',1],['katana',1],['medkit',2],['water',4],['food',3],['ammo-pistol',45],['bat',1],['energy',2],['gummies',5],['rifle',1],['ammo-rifle',17],['crowbar',1]]) inv.add(id, n)
    window.__survival.health = 72; window.__survival.hunger = 40; window.__survival.hydration = 25
    inv.changed()
  })()`)

  for (const [w, h] of sizes) {
    const tag = `${w}x${h}`
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(400)
    await evaluate('(() => { window.__ui.close(); document.querySelector(".death")?.classList.remove("show") })()')
    await sleep(200)
    await shot(`${tag}-1-hud`)
    await evaluate('window.__ui.openBag()')
    await sleep(300)
    await shot(`${tag}-2-bag`)
    await evaluate(`(() => {
      window.__ui.close()
      window.__ui.openChest = { id: 'chest:3,4', opened: false, toggle() {} }
      window.__ui.openBag()
    })()`)
    await sleep(300)
    await shot(`${tag}-3-chest`)
    await evaluate('window.__ui.close()')
    // Layout facts, so overflow is reported in numbers and not only seen.
    const facts = await evaluate(`(() => {
      window.__ui.openChest = { id: 'chest:3,4', opened: false, toggle() {} }
      window.__ui.openBag()
      const out = {}
      for (const sel of ['.hotbar', '.stats', '.ammo', '.panel .box', '.panel .box:last-child']) {
        const el = document.querySelector(sel); if (!el) continue
        const r = el.getBoundingClientRect()
        out[sel] = [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]
      }
      out.slot = document.querySelector('.hotbar .slot')?.getBoundingClientRect().width
      out.overflowX = document.documentElement.scrollWidth > innerWidth
      window.__ui.close()
      return out
    })()`)
    console.log(tag, JSON.stringify(facts))
  }
  console.log(`Screenshots saved in ${outDir}`)
  ws.close()
} finally {
  chrome?.kill()
  await server.close()
  await new Promise((r) => setTimeout(r, 500))
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
