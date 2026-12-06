// Smoke-tests mobile quality settings in the live Chrome tab via CDP.
// Usage: node dev/test-mobile.mjs [--port=9222] [--match=localhost:5173]
// The tab is reloaded and temporarily emulated as a touch phone, then restored.

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const port = option('port', '9222')
const match = option('match', 'localhost:5173')
const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const tab = tabs.find((item) => item.type === 'page' && item.url.includes(match))
if (!tab) throw new Error(`No Chrome page matched "${match}"`)

const ws = new WebSocket(tab.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = () => reject(new Error('Could not connect to Chrome DevTools'))
})

let nextId = 0
const pending = new Map()
ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (!message.id || !pending.has(message.id)) return
  const { resolve, reject } = pending.get(message.id)
  pending.delete(message.id)
  message.error ? reject(new Error(message.error.message)) : resolve(message.result)
}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId
  pending.set(id, { resolve, reject })
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async (expression, predicate, timeout = 15000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await evaluate(expression)
    if (predicate(value)) return value
    await sleep(50)
  }
  throw new Error(`Timed out waiting for ${expression}`)
}

const checks = []
const check = (name, ok, details) => {
  checks.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${details ? ` (${details})` : ''}`)
}

try {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
  })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await evaluate('delete window.__world; delete window.__renderer; true')
  await send('Page.reload', { ignoreCache: true })

  const ready = await waitFor(
    `(() => typeof window.__world !== 'undefined' && typeof window.__renderer !== 'undefined' ? {
      radius: __world.viewRadius, chunks: __world.chunks.size, queued: __world.queue.length,
      ratio: __renderer.getPixelRatio(), dpr: devicePixelRatio,
      touch: navigator.maxTouchPoints, coarse: matchMedia('(pointer: coarse)').matches
    } : null)()`,
    Boolean,
  )
  check('touch emulation detected', ready.touch > 0 || ready.coarse, `touch=${ready.touch}, coarse=${ready.coarse}`)
  check('mobile view radius selected', ready.radius === 4, `radius=${ready.radius}`)
  check('mobile pixel ratio capped', ready.ratio <= 1.5 && ready.dpr >= ready.ratio, `ratio=${ready.ratio}, device DPR=${ready.dpr}`)

  const staging = await waitFor(
    `(() => typeof window.__world !== 'undefined' ? ({chunks: __world.chunks.size, queued: __world.queue.length}) : null)()`,
    (value) => value.queued > 0 || value.chunks === 81,
  )
  check('initial chunks build over multiple frames', staging.queued > 0 && staging.chunks < 81,
    `chunks=${staging.chunks}, queued=${staging.queued}`)

  const complete = await waitFor(
    `(() => typeof window.__world !== 'undefined' ? ({chunks: __world.chunks.size, queued: __world.queue.length}) : null)()`,
    (value) => value.chunks === 81 && value.queued === 0,
  )
  check('mobile chunk queue completes', complete.chunks === 81 && complete.queued === 0,
    `chunks=${complete.chunks}, queued=${complete.queued}`)
} finally {
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.clearDeviceMetricsOverride')
  await evaluate('delete window.__world; delete window.__renderer; true').catch(() => {})
  await send('Page.reload')
  await waitFor(
    `(() => typeof window.__world !== 'undefined' ? ({radius: __world.viewRadius, chunks: __world.chunks.size, queued: __world.queue.length}) : null)()`,
    (value) => value && value.radius === 6 && value.chunks === 169 && value.queued === 0,
  )
  ws.close()
}

if (checks.some((ok) => !ok)) process.exitCode = 1
