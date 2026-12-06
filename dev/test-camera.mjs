// Tests that the camera never clips into a wall you are standing against, in your
// live Chrome (see dev/live.mjs for setup).
//
// Usage: node dev/test-camera.mjs
//
// The camera sees through a small rectangle (the near plane). If any corner of it is
// inside a solid block, the wall's surface is cut away and you see through the world.
// This puts the player flush against the stone walls of the test area, from both
// sides, at many view angles, and checks all four corners every time. A control run
// with the old camera values (0.3 offset, 0.1 near plane) must fail, which proves the
// test can catch the bug. Keep the game tab visible while it runs.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8' }).trim()

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}

// Runs inside the game tab. For every wall face and view angle, stands the player flush
// against the face, optionally with the old camera values, and counts the near-plane
// corners that end up inside stone.
const script = (old) => `(async () => {
  const P = __player, c = __camera, w = __world
  __controls.update = () => {} // hold each pose: no gravity while the player is placed (restored by the test)
  const V = c.position.constructor
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const near = c.near
  const HALF = 0.3 // half the collision box width
  const rows = []
  // The 2-block wall: stone at x -12..-5, z 6..7. Stand against its south face (z = 6) and north face (z = 8).
  const faces = [
    { name: 'south face', x: -8.5, z: 6 - HALF - 1e-4 },
    { name: 'north face', x: -8.5, z: 8 + HALF + 1e-4 },
  ]
  for (const face of faces) {
    let worst = 0, worstYaw = 0, bad = 0, total = 0
    for (let deg = 0; deg < 360; deg += 15) {
      for (const pitch of [-0.6, 0, 0.6]) {
        const yaw = deg * Math.PI / 180
        P.thirdPerson = false; P.velocity.set(0, 0, 0)
        P.position.set(face.x, 19, face.z); P.yaw = yaw; P.pitch = pitch
        ${old ? `
        // Old values: camera 0.1 further forward, near plane 0.1.
        c.near = 0.1; c.updateProjectionMatrix()
        await frame()
        c.position.x -= Math.sin(yaw) * 0.1 * Math.cos(pitch) * 0 + Math.sin(yaw) * 0.1
        c.position.z -= Math.cos(yaw) * 0.1
        ` : `await frame()`}
        c.updateMatrixWorld(); c.updateProjectionMatrix()
        let inside = 0
        for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
          const p = new V(x, y, -1).unproject(c)
          if (w.isSolidAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))) inside++
        }
        // The camera itself must not be inside stone either.
        if (w.isSolidAt(Math.floor(c.position.x), Math.floor(c.position.y), Math.floor(c.position.z))) inside++
        total++
        if (inside > 0) { bad++; if (inside > worst) { worst = inside; worstYaw = deg } }
      }
    }
    rows.push({ face: face.name, poses: total, poseWithClipping: bad, worstYawDeg: worstYaw })
  }
  c.near = near; c.updateProjectionMatrix()
  return rows
})()`

try {
  // Seeded terrain with the test area is what we want here (the walls are part of it).
  live('eval', '(() => { __world.setTerrain(__world.defaultTerrain); return true })()')
  await new Promise((r) => setTimeout(r, 1500))

  console.log('\nCurrent camera values')
  const config = JSON.parse(live('eval', `(async () => (await import('/src/configs/player.json')).default)()`))
  console.log(`  camera offset ${config.cameraForwardOffset}, near plane ${config.cameraNear}`)
  const now = JSON.parse(live('eval', script(false)))
  for (const r of now) check(`${r.face}: no clipping at any of ${r.poses} poses`, r.poseWithClipping === 0, `${r.poseWithClipping} poses clip${r.poseWithClipping ? `, worst at yaw ${r.worstYawDeg} deg` : ''}`)

  console.log('\nControl: the old values (offset 0.3, near plane 0.1) must clip')
  const old = JSON.parse(live('eval', script(true)))
  for (const r of old) check(`${r.face}: old values clip at some poses`, r.poseWithClipping > 0, `${r.poseWithClipping} of ${r.poses} poses clip`)
} finally {
  live('eval', '(() => { delete __controls.update; __player.reset(); return true })()')
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
