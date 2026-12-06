// Loads the game in headless Chrome and reports whether it started, plus any page errors.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'vite'
const root = process.argv[2]
const evalArg = process.argv.find((a) => a.startsWith('--eval='))?.slice(7) // optional JS to run in the page once the game has started
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } })
const profile = mkdtempSync(tmpdir() + '/p2-boot-')
const port = 9800 + Math.floor(Math.random() * 100)
let chrome
try {
  await server.listen()
  chrome = spawn(CHROME, ['--headless=new', '--ignore-gpu-blocklist', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=800,500', 'about:blank'], { stdio: 'ignore' })
  let tabs
  for (let i = 0; i < 50 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() } catch { await new Promise((r) => setTimeout(r, 200)) } }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok) => { ws.onopen = ok })
  let id = 0; const pending = new Map(); const errors = []
  ws.onmessage = (e) => { const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' ')) }
  const send = (method, params = {}) => new Promise((ok) => { pending.set(++id, ok); ws.send(JSON.stringify({ id, method, params })) })
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.navigate', { url: server.resolvedUrls.local[0] })
  let started = false
  for (let i = 0; i < 100 && !started; i++) { await new Promise((r) => setTimeout(r, 300)); const r = await send('Runtime.evaluate', { expression: 'typeof window.__menu === "object" && window.__world.chunks.size > 0', returnByValue: true }); started = r.result.value === true }
  await new Promise((r) => setTimeout(r, 1500))
  // A shader that fails to compile does not throw: the page keeps running and draws nothing. three.js logs it
  // and marks the program as not runnable, so ask the renderer, and make a broken shader fail the check.
  const programs = (await send('Runtime.evaluate', { expression: '(() => { const list = window.__renderer.info.programs ?? []; const bad = list.filter((p) => p.diagnostics && !p.diagnostics.runnable); return { total: list.length, failed: bad.length } })()', returnByValue: true })).result.value
  const shaderFailed = !programs || programs.failed > 0
  console.log(started && !shaderFailed ? 'GAME STARTED' : 'GAME DID NOT START')
  console.log(`shader programs: ${programs ? `${programs.total} compiled, ${programs.failed} failed` : 'unknown'}`)
  console.log('errors:', errors.length ? [...new Set(errors)].slice(0, 6).join('\n  ') : 'none')
  if (evalArg) { const r = await send('Runtime.evaluate', { expression: evalArg, returnByValue: true, awaitPromise: true }); console.log('eval:', JSON.stringify(r.result.value ?? r.exceptionDetails?.exception?.description)) }
  ws.close()
} finally { chrome?.kill(); await server.close(); await new Promise((r) => setTimeout(r, 400)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) }
