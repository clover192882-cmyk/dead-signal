// Tests double-tap sprint in your live Chrome (see dev/live.mjs for setup).
//
// Usage: node dev/test-sprint.mjs
//
// Sends real key events (double-taps included), and measures the player's actual speed
// from inside the game loop. Switches the world to flat test terrain and back.
// Keep the game tab visible while it runs.
import { execFileSync, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8' }).trim()
const js = (expression) => JSON.parse(live('eval', expression))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const key = (code, ...options) => new Promise((done) => spawn('node', ['dev/live.mjs', 'key', code, ...options], { cwd: root, stdio: 'ignore' }).on('close', done))

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance

const state = () => js('({ sprinting: __controls.sprinting, keys: [...__controls.keys], x: __player.position.x, y: __player.position.y, z: __player.position.z })')
const place = (x, z, yaw = 0) => js(`(() => { const P = __player; P.reset(); P.position.set(${x}, 20, ${z}); P.yaw = ${yaw}; __controls.sprinting = false; __controls.lastTap.clear(); return true })()`)
const terrain = (rule) => js(`(async () => { const base = __world.flatTerrain; __world.setTerrain(${rule ? `(x, y, z) => (${rule}) ? 2 : base(x, y, z)` : 'base'}); await new Promise((r) => setTimeout(r, 900)); return true })()`)

// Median horizontal speed while a key sequence runs, sampled once per rendered frame.
async function speed(code, yaw, ...options) {
  place(-40, -40, yaw)
  js('(() => { if (!window.__speed) { window.__speed = { samples: [], on: false }; let px = 0, pz = 0, pt = null; const tick = (t) => { const P = __player; if (pt !== null && window.__speed.on) window.__speed.samples.push(Math.hypot(P.position.x - px, P.position.z - pz) / ((t - pt) / 1000)); px = P.position.x; pz = P.position.z; pt = t; requestAnimationFrame(tick) }; requestAnimationFrame(tick) } window.__speed.samples = []; return true })()')
  await sleep(700)
  js('(() => { window.__speed.on = true; return true })()')
  await key(code, ...options)
  js('(() => { window.__speed.on = false; return true })()')
  return js('(() => { const s = window.__speed.samples.slice(5, -3).sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0 })()')
}

const frames = js('(async () => { let n = 0; const stop = performance.now() + 600; await Promise.race([new Promise((done) => { const tick = () => { n++; performance.now() < stop ? requestAnimationFrame(tick) : done() }; requestAnimationFrame(tick) }), new Promise((r) => setTimeout(r, 2500))]); return n })()')
if (frames < 10) {
  console.error('The game tab is not rendering. Bring the Chrome window to the front, keep it visible, and run again.')
  process.exit(2)
}
const config = js("(async () => (await import('/src/configs/player.json')).default)()")
const WALK = config.walkSpeed
const SPRINT = config.walkSpeed * config.sprintMultiplier

try {
  terrain(null)

  console.log(`\n1. Speed (walk ${WALK}, sprint ${SPRINT.toFixed(1)} blocks/s)`)
  check('a single press walks', near(await speed('KeyW', 0, '--hold=1500'), WALK, 0.25))
  for (const [code, yaw] of [['KeyW', 0], ['KeyA', 0], ['KeyS', 0], ['KeyD', 0.9]]) {
    check(`double-tap ${code.slice(3)} sprints`, near(await speed(code, yaw, '--taps=2', '--gap=100', '--hold=1500'), SPRINT, 0.25))
  }
  check('a second tap 600 ms later does not sprint', near(await speed('KeyW', 0, '--taps=2', '--gap=600', '--hold=1500'), WALK, 0.25))
  check('a second tap 250 ms later does sprint', near(await speed('KeyW', 0, '--taps=2', '--gap=210', '--hold=1500'), SPRINT, 0.25))

  console.log('\n2. Ending and mixing')
  place(-40, -40)
  await sleep(600)
  await key('KeyW', '--taps=2', '--gap=100', '--hold=600')
  await sleep(200)
  check('sprint ends when W is released', state().sprinting === false)
  place(-40, -40)
  await sleep(600)
  await key('KeyW', '--hold=40')
  await sleep(100)
  await key('KeyA', '--hold=700')
  check('W then A is not a double-tap', state().sprinting === false)
  place(-40, -40)
  await sleep(600)
  const held = spawn('node', ['dev/live.mjs', 'key', 'KeyW', '--taps=2', '--gap=100', '--hold=2500'], { cwd: root, stdio: 'ignore' })
  const heldDone = new Promise((done) => held.on('close', done))
  await sleep(900)
  await key('KeyD', '--hold=300')
  check('tapping D during a W sprint keeps sprinting', state().sprinting === true)
  await heldDone

  console.log('\n3. Jumping and steps')
  place(-40, -40)
  await sleep(600)
  const run = spawn('node', ['dev/live.mjs', 'key', 'KeyW', '--taps=2', '--gap=100', '--hold=2200'], { cwd: root, stdio: 'ignore' })
  const runDone = new Promise((done) => run.on('close', done))
  await sleep(800)
  js('(() => { window.__peak = __player.position.y; window.__trackPeak = true; const t = () => { window.__peak = Math.max(window.__peak, __player.position.y); if (window.__trackPeak) requestAnimationFrame(t) }; requestAnimationFrame(t); return true })()')
  await key('Space', '--hold=80')
  await sleep(900)
  const jump = js('(() => { window.__trackPeak = false; return { rise: window.__peak - 20, sprinting: __controls.sprinting } })()')
  check('can jump while sprinting', jump.rise > 1.0, `rose ${jump.rise.toFixed(2)} blocks`)
  check('the sprint continues through the jump', jump.sprinting === true)
  await runDone

  // A wide platform from z = -80 to -60, so the player ends up on top of it.
  terrain('x >= -60 && x < 60 && z >= -80 && z < -60 && y >= 20 && y < 21')
  place(-40, -50)
  await sleep(700)
  await key('KeyW', '--taps=2', '--gap=100', '--hold=2500')
  let s = state()
  check('sprint auto-jumps onto a one-block step and keeps going', near(s.y, 21, 0.05) && s.z < -64, `feet y ${s.y.toFixed(2)}, z ${s.z.toFixed(1)}`)
  terrain('x >= -60 && x < 60 && z >= -80 && z < -60 && y >= 20 && y < 22')
  place(-40, -50)
  await sleep(700)
  await key('KeyW', '--taps=2', '--gap=100', '--hold=2500')
  s = state()
  check('sprint stops at a two-block wall without jumping', near(s.y, 20, 0.05) && near(s.z, -59.7, 0.1), `feet y ${s.y.toFixed(2)}, z ${s.z.toFixed(2)}`)
  terrain(null)

  console.log('\n4. Focus loss')
  place(-40, -40)
  await sleep(600)
  await key('KeyW', '--taps=2', '--gap=100', '--hold=300')
  js('(() => { window.dispatchEvent(new Event("blur")); return true })()')
  check('losing focus clears the sprint and held keys', state().sprinting === false && state().keys.length === 0)
} finally {
  js('(() => { __world.setTerrain(__world.defaultTerrain); __player.reset(); __controls.sprinting = false; return true })()')
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
