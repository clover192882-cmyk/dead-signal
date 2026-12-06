// Draws every item's inventory icon (dev/icon-generator.js) in your live Chrome and saves them as
// 32x32 PNG files in public/textures/icon/, plus a contact sheet for checking them.
//
//   node dev/make-item-icons.mjs [--sheet=icons-sheet.png] [--port=9222] [--match=localhost:5173]
//
// Needs the dev server and Chrome set up like dev/live.mjs (see the top of that file).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const port = option('port', '9222')
const match = option('match', 'localhost:5173')
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures', 'icon')
const sheetFile = resolve(option('sheet', 'icons-sheet.png'))

const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const tab = tabs.find((t) => t.type === 'page' && t.url.includes(match))
if (!tab) { console.error(`No tab with "${match}" in its URL.`); process.exit(1) }
const ws = new WebSocket(tab.webSocketDebuggerUrl)
await new Promise((resolveOpen) => { ws.onopen = resolveOpen })
let n = 0
const pending = new Map()
ws.onmessage = (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id) }
const send = (method, params = {}) => new Promise((r) => { const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })

await send('Runtime.enable')
// Cache-busting query so an edited generator is picked up without reloading the game.
const { result } = await send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const { itemIcon } = await import('/dev/icon-generator.js?t=' + Date.now())
    const { ITEMS } = await import('/src/scripts/items.js')
    const ids = Object.keys(ITEMS), icons = {}, missing = []
    for (const id of ids) { const url = itemIcon(id, ITEMS[id].type); if (url) icons[id] = url.split(',')[1]; else missing.push(id) }
    const S = 112, cols = 5, rows = Math.ceil(ids.length / cols)
    const c = document.createElement('canvas'); c.width = cols * (S + 12) + 12; c.height = rows * (S + 30) + 12
    const g = c.getContext('2d'); g.fillStyle = '#15171a'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false
    g.font = '12px sans-serif'; g.textAlign = 'center'
    for (const [i, id] of ids.entries()) {
      if (!icons[id]) continue
      const x = 12 + (i % cols) * (S + 12), y = 12 + Math.floor(i / cols) * (S + 30)
      g.fillStyle = '#000a'; g.fillRect(x, y, S, S); g.strokeStyle = '#fff3'; g.strokeRect(x + .5, y + .5, S - 1, S - 1)
      const img = new Image(); img.src = 'data:image/png;base64,' + icons[id]; await img.decode()
      g.drawImage(img, x + 8, y + 8, S - 16, S - 16)
      g.fillStyle = '#ccc'; g.fillText(ITEMS[id].name, x + S / 2, y + S + 16)
    }
    return JSON.stringify({ icons, missing, sheet: c.toDataURL().split(',')[1] })
  })()`,
})
ws.close()
if (result.exceptionDetails) { console.error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); process.exit(1) }
const { icons, missing, sheet } = JSON.parse(result.result.value)
mkdirSync(out, { recursive: true })
for (const [id, data] of Object.entries(icons)) writeFileSync(join(out, `${id}.png`), Buffer.from(data, 'base64'))
writeFileSync(sheetFile, Buffer.from(sheet, 'base64'))
console.log(`${Object.keys(icons).length} icons written to ${out}`)
console.log(`contact sheet: ${sheetFile}`)
if (missing.length) console.log(`no icon drawn for: ${missing.join(', ')}`)
