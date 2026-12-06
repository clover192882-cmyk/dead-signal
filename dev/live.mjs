// Talks to a Chrome you started with --remote-debugging-port=9222, so numbers
// come from your real GPU and real timing.
//
// Usage:
//   node dev/live.mjs stats [--samples=5] [--interval=600]   profiler numbers (median of several samples)
//   node dev/live.mjs shot [output.png]                      screenshot of the open game tab
//   node dev/live.mjs eval "<js expression>"                 run JS in the game tab, print the result
//   node dev/live.mjs key <Space|KeyW|...> [--hold=300] [--taps=2 --gap=100]   press a real key in the game tab (--taps=2: double-tap)
//   node dev/live.mjs reload                                 reload the game tab
//
// Options: --port=9222  --match=localhost:5173 (which tab to use)
//
// Start Chrome first (close all Chrome windows before running this):
//   & "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="$env:TEMP\p2-chrome-live" http://localhost:5173
//
// Only connects to 127.0.0.1. The game tab must be visible, because Chrome
// pauses rendering (and the profiler) in background tabs.
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const command = args[0]
const positional = args.slice(1).filter((a) => !a.startsWith('--'))
const option = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback

const port = option('port', '9222')
const match = option('match', 'localhost:5173')

async function connect() {
  let tabs
  try {
    tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  } catch {
    fail(`Cannot reach Chrome on port ${port}. Start Chrome with --remote-debugging-port=${port} (see the top of this file).`)
  }
  const tab = tabs.find((t) => t.type === 'page' && t.url.includes(match))
  if (!tab) fail(`No tab with "${match}" in its URL. Open tabs:\n` + tabs.map((t) => `  ${t.url}`).join('\n'))

  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((ok, no) => {
    ws.onopen = ok
    ws.onerror = () => no(new Error('WebSocket connection failed'))
  })

  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      const { ok, no } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? no(new Error(msg.error.message)) : ok(msg.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      pending.set(++id, { ok, no })
      ws.send(JSON.stringify({ id, method, params }))
    })
  return { send, close: () => ws.close() }
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const evaluate = async (page, expression) => {
  const { result, exceptionDetails } = await page.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (exceptionDetails) fail(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

const page = await connect()
try {
  if (command === 'stats') {
    const samples = Number(option('samples', 5))
    const interval = Number(option('interval', 600))
    const taken = []
    for (let i = 0; i < samples; i++) {
      const stats = await evaluate(page, 'JSON.stringify(window.__profiler ?? null)')
      const parsed = JSON.parse(stats)
      if (!parsed || parsed.fps === undefined) {
        fail('No profiler numbers yet. Make sure the game tab is visible (not minimized or in a background tab).')
      }
      taken.push(parsed)
      if (i < samples - 1) await new Promise((r) => setTimeout(r, interval))
    }
    const keys = Object.keys(taken[0]).filter((k) => typeof taken[0][k] === 'number')
    const out = { samples }
    for (const k of keys) out[k] = Number(median(taken.map((s) => s[k])).toFixed(2))
    out.position = taken.at(-1).position.map((v) => Number(v.toFixed(1)))
    console.log(JSON.stringify(out, null, 2))
  } else if (command === 'shot') {
    const output = resolve(positional[0] ?? join(tmpdir(), 'p2-live-shot.png'))
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(output, Buffer.from(data, 'base64'))
    console.log(`Screenshot saved: ${output}`)
  } else if (command === 'key') {
    // Sends real keyboard events (keydown, wait, keyup), so the game's own key handlers run.
    const codes = { Space: [' ', 32], KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], KeyE: ['e', 69], KeyF: ['f', 70], KeyV: ['v', 86], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40] }
    const code = positional[0]
    if (!codes[code]) fail(`Usage: node dev/live.mjs key <${Object.keys(codes).join('|')}> [--hold=300]`)
    const [key, keyCode] = codes[code]
    const event = { code, key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }
    // --taps=2 presses the key twice (a double-tap). The first taps are short, with --gap ms
    // between them, and the last press is held for --hold ms.
    const taps = Number(option('taps', 1))
    const gap = Number(option('gap', 100))
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < taps; i++) {
      const last = i === taps - 1
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event })
      await wait(last ? Number(option('hold', 300)) : 40)
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
      if (!last) await wait(gap)
    }
    console.log(`Pressed ${code} ${taps > 1 ? `${taps} times (gap ${gap} ms), last one held` : 'held'} for ${option('hold', 300)} ms.`)
  } else if (command === 'eval') {
    if (!positional[0]) fail('Usage: node dev/live.mjs eval "<js expression>"')
    console.log(JSON.stringify(await evaluate(page, positional[0]), null, 2))
  } else if (command === 'reload') {
    await page.send('Page.reload')
    console.log('Reloaded.')
  } else {
    fail('Commands: stats, shot, eval, reload (see the top of dev/live.mjs)')
  }
} finally {
  page.close()
}
