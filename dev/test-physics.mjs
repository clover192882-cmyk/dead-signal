// Tests gravity, jumping and collision in your live Chrome (see dev/live.mjs for setup).
//
// Usage: node dev/test-physics.mjs
//
// Holds keys through the game's own controls, so it exercises the real code path.
// Puts test blocks into the world (a wall, a ceiling, a thin floor) and restores
// the terrain and the player at the end. Keep the game tab visible while it runs.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8' }).trim()
const run = (body) => JSON.parse(live('eval', `(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const P = __player; const K = __controls.keys; ${body} })()`))

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}
const near = (a, b, tolerance = 0.05) => Math.abs(a - b) <= tolerance

// Ground is the top of the grass block at y=19, so feet rest at y=20.
const GROUND = 20
// Put the player on the ground at a spot with nothing around it (the tree is at 4,4).
const PLACE = 'P.reset(); P.position.set(-20, 20.0, -20); P.yaw = -Math.PI / 2; await sleep(400);'
// Replace the terrain with the base terrain plus extra solid blocks, rebuilding the world.
const WITH = (rule) => `window.__base ??= __world.terrain; const base = __base; __world.setTerrain((x, y, z) => (${rule}) ? 2 : base(x, y, z)); await sleep(800);`

// The game loop must be running. Chrome stops drawing frames in a covered or background
// window, and then nothing falls or moves, so every check would fail for the wrong reason.
const frames = run(`let n = 0; const stop = performance.now() + 600; await Promise.race([new Promise((done) => { const tick = () => { n++; performance.now() < stop ? requestAnimationFrame(tick) : done() }; requestAnimationFrame(tick) }), sleep(2500)]); return n`)
if (frames < 10) {
  console.error(`The game tab is not rendering (${frames} frames in 0.6 s). Bring the Chrome window to the front, keep it visible, and run again.`)
  process.exit(2)
}

try {
  // These tests need known flat ground (grass top at y=20), not the seeded terrain.
  run(`__world.setTerrain(__world.flatTerrain); await sleep(800); return true`)
  console.log('\n1. Gravity')
  let r = run(`P.reset(); P.position.set(-20, 30, -20); P.velocity.set(0, 0, 0); await sleep(2500); return { y: P.position.y, ground: P.onGround }`)
  check('falls and stops on the ground', near(r.y, GROUND, 0.01) && r.ground, `feet y = ${r.y.toFixed(3)}`)
  // Falling 39 blocks reaches 50 blocks/s (v^2 = 2 g h), so start high enough to hit the cap.
  r = run(`P.reset(); P.position.set(-20, 120, -20); P.velocity.set(0, 0, 0); let maxFall = 0; for (let i = 0; i < 200; i++) { await sleep(16); maxFall = Math.min(maxFall, P.velocity.y) } return { maxFall }`)
  check('fall speed reaches the cap and stays there', r.maxFall <= -49.9 && r.maxFall >= -50.001, `fastest ${r.maxFall.toFixed(1)} (cap 50)`)
  run(`await sleep(2000); return true`)

  console.log('\n2. Jump')
  r = run(`${PLACE} K.add('Space'); let peak = 0; for (let i = 0; i < 90; i++) { await sleep(16); peak = Math.max(peak, P.position.y) } K.delete('Space'); await sleep(1200); return { peak, y: P.position.y }`)
  // v^2 / 2g = 9^2 / 64 = 1.27 blocks
  check('rises about 1.27 blocks (v^2 / 2g)', near(r.peak - GROUND, 1.27, 0.12), `peak +${(r.peak - GROUND).toFixed(2)}`)
  check('lands back on the ground', near(r.y, GROUND, 0.01), `feet y = ${r.y.toFixed(3)}`)
  // Teleport up, then wait a moment so the game notices the player is airborne before Space is pressed.
  r = run(`${PLACE} P.velocity.set(0, 0, 0); P.position.y = 26; await sleep(100); K.add('Space'); await sleep(100); const during = P.velocity.y; K.delete('Space'); return { during }`)
  check('cannot jump in mid-air', r.during < 0, `vertical speed ${r.during.toFixed(1)}`)

  console.log('\n3. Walls')
  r = run(`${PLACE} ${WITH('x >= -16 && x < -15 && z >= -22 && z < -18 && y >= 20 && y < 24')} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(2500); K.delete('KeyW'); return { x: P.position.x }`)
  // wall face at x = -16, half width 0.3
  check('walking into a wall stops at its face', near(r.x, -16.3, 0.02), `x = ${r.x.toFixed(3)} (expected -16.300)`)
  // A long wall, so a diagonal walk definitely hits its face. Walking toward +x and -z, the player
  // must stop at the face in x but keep moving in z.
  r = run(`${WITH('x >= -16 && x < -15 && z >= -60 && z < 20 && y >= 20 && y < 24')} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 4; K.add('KeyW'); await sleep(1800); K.delete('KeyW'); return { x: P.position.x, z: P.position.z }`)
  check('slides along the wall at an angle', near(r.x, -16.3, 0.02) && r.z < -24, `x = ${r.x.toFixed(3)} (stopped at the face), z = ${r.z.toFixed(2)} (kept moving)`)
  r = run(`P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); K.add('Space'); await sleep(2500); K.delete('KeyW'); K.delete('Space'); return { x: P.position.x }`)
  check('cannot jump over a 4-block wall', r.x < -16.29, `x = ${r.x.toFixed(3)}`)

  console.log('\n4. Step up one block')
  r = run(`${WITH('x >= -16 && x < 20 && z >= -22 && z < -18 && y >= 20 && y < 21')} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(900); K.add('Space'); await sleep(400); K.delete('Space'); await sleep(1200); K.delete('KeyW'); return { x: P.position.x, y: P.position.y }`)
  check('jumps onto a 1-block step', r.x > -15 && near(r.y, GROUND + 1, 0.02), `x = ${r.x.toFixed(2)}, feet y = ${r.y.toFixed(3)}`)

  console.log('\n4b. Auto-jump (only W held, Space never pressed)')
  const STEP = WITH('x >= -16 && x < 20 && z >= -22 && z < -18 && y >= 20 && y < 21')
  r = run(`${STEP} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(2500); K.delete('KeyW'); return { x: P.position.x, y: P.position.y }`)
  check('walks up a 1-block step by itself', r.x > -10 && near(r.y, GROUND + 1, 0.02), `x = ${r.x.toFixed(2)}, feet y = ${r.y.toFixed(3)}`)
  r = run(`${WITH('x >= -16 && x < -15 && z >= -22 && z < -18 && y >= 20 && y < 22')} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(2500); K.delete('KeyW'); return { x: P.position.x, y: P.position.y }`)
  check('does not jump at a 2-block wall', near(r.x, -16.3, 0.02) && near(r.y, GROUND, 0.02), `x = ${r.x.toFixed(3)}, feet y = ${r.y.toFixed(3)}`)
  r = run(`${STEP} P.reset(); __controls.autoJump = false; P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(2500); K.delete('KeyW'); __controls.autoJump = true; return { x: P.position.x, y: P.position.y }`)
  check('stays put at a 1-block step when auto-jump is off', near(r.x, -16.3, 0.02) && near(r.y, GROUND, 0.02), `x = ${r.x.toFixed(3)}, feet y = ${r.y.toFixed(3)}`)
  r = run(`${WITH('x >= -22 && x < -18 && z >= -22 && z < -18 && y === 22')} P.reset(); P.position.set(-20, 20, -20); P.yaw = -Math.PI / 2; K.add('KeyW'); await sleep(1500); K.delete('KeyW'); return { y: P.position.y }`)
  check('does not jump when there is no wall (a ceiling overhead)', near(r.y, GROUND, 0.02), `feet y = ${r.y.toFixed(3)}`)

  console.log('\n5. Ceiling')
  r = run(`${WITH('x >= -22 && x < -18 && z >= -22 && z < -18 && y === 22')} P.reset(); P.position.set(-20, 20, -20); await sleep(400); K.add('Space'); let peak = 0; for (let i = 0; i < 60; i++) { await sleep(16); peak = Math.max(peak, P.position.y) } K.delete('Space'); return { peak }`)
  // ceiling bottom at y = 22, player is 1.8 tall -> feet reach at most 20.2
  check('head stops at the ceiling', r.peak <= 20.21 && r.peak > 20.1, `highest feet y = ${r.peak.toFixed(3)} (limit 20.200)`)

  console.log('\n6. Thin floor, no falling through')
  r = run(`${WITH('x >= -22 && x < -18 && z >= -22 && z < -18 && y === 25')} P.reset(); P.position.set(-20, 31, -20); P.velocity.set(0, 0, 0); await sleep(1500); return { y: P.position.y }`)
  check('lands on a 1-block floor after a fall', near(r.y, 26, 0.02), `feet y = ${r.y.toFixed(3)}`)
  const tunnel = JSON.parse(
    live('eval', `(async () => { const { moveAndCollide } = await import('/src/scripts/physics.js'); const P = __player; P.velocity.set(0, -50, 0); P.position.set(-20, 31, -20); moveAndCollide(P, 0.5, (x, y, z) => __world.isSolidAt(x, y, z)); return P.position.y })()`),
  )
  check('a huge step (dt = 0.5 s at 50 blocks/s) still cannot skip the floor', near(tunnel, 26, 0.02), `feet y = ${tunnel.toFixed(3)}`)
} finally {
  run(`K.clear(); __world.setTerrain(__world.defaultTerrain); P.reset(); return true`)
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
