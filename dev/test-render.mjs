// Tests each rendering feature one at a time in your live Chrome (see dev/live.mjs
// for how to start it). Each feature is switched off and on, and the script checks
// two things:
//   1. the saving is real (fewer quads / draw calls), and
//   2. the picture is essentially identical (under 0.5% of pixels differ, none by more than 40/255), so nothing visible was lost.
//      Tiny differences are expected when triangles change, because edge pixels rasterise slightly differently.
//
// Usage: node dev/test-render.mjs
//
// It changes the game tab (view radius, camera, options) and restores them at the end.
// Keep the game tab visible while it runs.
import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diffPngs } from './png-diff.mjs'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const shotPath = join(tmpdir(), 'p2-test-shot.png')
let shotCount = 0
const TOLERANCE = 0.005 // fraction of pixels allowed to differ (triangle-edge pixels)
const MAX_COLOR_DIFF = 40 // biggest allowed difference in any colour channel (0-255)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8' }).trim()
const js = (expression) => JSON.parse(live('eval', expression))

const BASE = { frustumCulling: true, backfaceCulling: true, faceCulling: true, greedyMeshing: true, occlusionCulling: true }
// Camera looking away from the tree (ground and chunk borders only), looking at the tree, and straight up.
const VIEWS = {
  ground: { yaw: Math.PI, pitch: -0.35 },
  tree: { yaw: 0, pitch: 0.1 },
  sky: { yaw: 0, pitch: 1.5 },
  wall: { yaw: -Math.PI / 2, pitch: 0, position: [0, 22, 0] }, // looking at a test wall, with chunks hidden behind it
  wallTop: { yaw: -Math.PI / 2, pitch: -0.3, position: [0, 40, 0] }, // same place, but above the wall
  trunk: { yaw: 0, pitch: -0.5, position: [4.5, 21.5, 8] }, // opaque log only, no leaves in frame
}

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}

async function configure(options, radius) {
  js(`(() => { const w = __world; w.viewRadius = ${radius}; w.setOptions(${JSON.stringify({ ...BASE, ...options })}); return true })()`)
  const expected = (2 * radius + 1) ** 2
  for (let i = 0; i < 100 && js('__world.chunks.size') !== expected; i++) await sleep(200)
}

async function measure(view) {
  const { yaw, pitch, position = [0, 27, 14] } = VIEWS[view]
  // Gravity must not move the camera: the controls' update is switched off while a view is held (restored in finally).
  js(`(() => { const P = __player; __controls.update = () => {}; const [x, y, z] = [${position.join(', ')}]; P.thirdPerson = false; P.velocity.set(0, 0, 0); P.yaw = ${yaw}; P.pitch = ${pitch}; P.position.set(x + Math.sin(${yaw}) * 0.2, y - 1.62, z + Math.cos(${yaw}) * 0.2); P.stopMotion(); document.querySelector('pre').style.display = 'none'; return true })()`)
  await sleep(1300) // let the profiler refresh (it updates every 0.5 s)
  live('shot', shotPath)
  const file = join(tmpdir(), `p2-test-${view}-${++shotCount}.png`)
  copyFileSync(shotPath, file)
  return { ...js('window.__profiler'), file }
}

const difference = (a, b) => diffPngs(a.file, b.file)
const same = (a, b) => {
  const d = difference(a, b)
  return d.differing / d.total <= TOLERANCE && d.maxDifference <= MAX_COLOR_DIFF
}
const percent = (a, b) => {
  const d = difference(a, b)
  return `${d.differing} of ${d.total} pixels differ, max colour difference ${d.maxDifference}`
}

try {
  // Adaptive resolution changes the render size when the GPU is busy, which would make the two
  // pictures of a comparison differ for a reason unrelated to the feature under test.
  js('(() => { __resolution.setEnabled(false); return true })()')
  // These tests need known flat ground (grass at y=19, a tree at 4,4), not the seeded terrain.
  js('(() => { __world.setTerrain(__world.flatTerrain); return true })()')
  console.log('\n1. Voxel face culling (greedy off, view radius 2)')
  await configure({ faceCulling: false, greedyMeshing: false }, 2)
  const faceOff = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk') }
  await configure({ faceCulling: true, greedyMeshing: false }, 2)
  const faceOn = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk') }
  console.log(`  quads ${faceOff.ground.quads} -> ${faceOn.ground.quads}, triangles ${faceOff.ground.triangles} -> ${faceOn.ground.triangles}`)
  check('removes faces', faceOn.ground.quads < faceOff.ground.quads * 0.5)
  check('ground picture unchanged', same(faceOff.ground, faceOn.ground), percent(faceOff.ground, faceOn.ground))
  console.log(`  info  leaves view: ${percent(faceOff.tree, faceOn.tree)} (leaves are see-through; not a pass/fail check)`)
  check('trunk picture unchanged (opaque blocks)', same(faceOff.trunk, faceOn.trunk), percent(faceOff.trunk, faceOn.trunk))

  console.log('\n2. Greedy meshing (face culling on, view radius 2)')
  const greedyOff = faceOn
  await configure({ greedyMeshing: true }, 2)
  const greedyOn = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk') }
  console.log(`  quads ${greedyOff.ground.quads} -> ${greedyOn.ground.quads}, triangles ${greedyOff.ground.triangles} -> ${greedyOn.ground.triangles}`)
  check('merges quads', greedyOn.ground.quads < greedyOff.ground.quads * 0.1)
  check('ground picture unchanged (texture repeats correctly)', same(greedyOff.ground, greedyOn.ground), percent(greedyOff.ground, greedyOn.ground))
  console.log(`  info  leaves view: ${percent(greedyOff.tree, greedyOn.tree)} (leaves are see-through; not a pass/fail check)`)
  check('trunk picture unchanged (opaque blocks)', same(greedyOff.trunk, greedyOn.trunk), percent(greedyOff.trunk, greedyOn.trunk))

  console.log('\n3. Backface culling (view radius 6)')
  await configure({ backfaceCulling: false }, 6)
  const backOff = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk') }
  await configure({ backfaceCulling: true }, 6)
  const backOn = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk') }
  check('material is front-face only', js('__world.material.side') === 0)
  check('ground picture unchanged (every face winds outward)', same(backOff.ground, backOn.ground), percent(backOff.ground, backOn.ground))
  console.log(`  info  leaves view: ${percent(backOff.tree, backOn.tree)} (leaves are see-through; not a pass/fail check)`)
  check('trunk picture unchanged (opaque blocks)', same(backOff.trunk, backOn.trunk), percent(backOff.trunk, backOn.trunk))
  js('(() => { __world.material.side = 1; __world.material.needsUpdate = true; return true })()')
  const flipped = await measure('ground')
  check('control: culling the other side changes the picture', !same(flipped, backOn.ground), percent(flipped, backOn.ground))
  console.log(`  note: triangle count is the same on/off (${backOff.ground.triangles} / ${backOn.ground.triangles}); backface culling saves GPU rasterisation, which the counters cannot show`)

  console.log('\n4. Frustum culling (view radius 6)')
  await configure({ frustumCulling: false }, 6)
  const frustumOff = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk'), sky: await measure('sky') }
  await configure({ frustumCulling: true }, 6)
  const frustumOn = { ground: await measure('ground'), tree: await measure('tree'), trunk: await measure('trunk'), sky: await measure('sky') }
  // Chunks are drawn in one batch per material, so culling a chunk removes its triangles from a
  // multi-draw call but not the call itself: the saving shows in triangles, not in draw calls.
  console.log(`  triangles   ground ${frustumOff.ground.triangles} -> ${frustumOn.ground.triangles}, tree ${frustumOff.tree.triangles} -> ${frustumOn.tree.triangles}, sky ${frustumOff.sky.triangles} -> ${frustumOn.sky.triangles}`)
  console.log(`  draw calls  ground ${frustumOff.ground.drawCalls} -> ${frustumOn.ground.drawCalls}, tree ${frustumOff.tree.drawCalls} -> ${frustumOn.tree.drawCalls}, sky ${frustumOff.sky.drawCalls} -> ${frustumOn.sky.drawCalls}`)
  check('skips chunks outside the view', frustumOn.ground.triangles < frustumOff.ground.triangles * 0.7)
  check('looking at the sky draws almost nothing', frustumOn.sky.drawCalls <= 2 && frustumOn.sky.triangles < frustumOff.sky.triangles * 0.05)
  check('ground picture unchanged', same(frustumOff.ground, frustumOn.ground), percent(frustumOff.ground, frustumOn.ground))
  check('tree picture unchanged', same(frustumOff.tree, frustumOn.tree), percent(frustumOff.tree, frustumOn.tree))
  check('trunk picture unchanged', same(frustumOff.trunk, frustumOn.trunk), percent(frustumOff.trunk, frustumOn.trunk))

  console.log('\n5. Occlusion culling (view radius 6, test wall 30 blocks tall across chunk column 2)')
  js('(() => { const base = __world.terrain; window.__baseTerrain = base; __world.setTerrain((x, y, z) => (x >= 32 && x < 48 && y < 30 ? 2 : base(x, y, z))); return true })()')
  await configure({ occlusionCulling: false }, 6)
  const occOff = { wall: await measure('wall'), wallTop: await measure('wallTop') }
  await configure({ occlusionCulling: true }, 6)
  const occOn = { wall: await measure('wall'), wallTop: await measure('wallTop') }
  console.log(`  hidden chunks  behind wall ${occOff.wall.occluded ?? 0} -> ${occOn.wall.occluded}, above wall ${occOn.wallTop.occluded}`)
  console.log(`  draw calls     behind wall ${occOff.wall.drawCalls} -> ${occOn.wall.drawCalls}, triangles ${occOff.wall.triangles} -> ${occOn.wall.triangles}`)
  check('hides chunks behind the wall', occOn.wall.occluded > 0 && occOn.wall.triangles < occOff.wall.triangles)
  check('wall picture unchanged', same(occOff.wall, occOn.wall), percent(occOff.wall, occOn.wall))
  // From 10 blocks above the wall top, chunks right behind it are still hidden (the line of
  // sight clips the wall), but far ones are not, so fewer are hidden than at ground level.
  check('hides fewer chunks from above the wall than from behind it', occOn.wallTop.occluded < occOn.wall.occluded)
  check('above-wall picture unchanged', same(occOff.wallTop, occOn.wallTop), percent(occOff.wallTop, occOn.wallTop))
  js('(() => { __world.setTerrain(window.__baseTerrain); return true })()')

  console.log('\n6. Everything off vs everything on (view radius 2, tree view)')
  await configure({ frustumCulling: false, backfaceCulling: false, faceCulling: false, greedyMeshing: false, occlusionCulling: false }, 2)
  const allOff = await measure('tree')
  await configure({}, 2)
  const allOn = await measure('tree')
  console.log(`  quads ${allOff.quads} -> ${allOn.quads}, triangles ${allOff.triangles} -> ${allOn.triangles}, draw calls ${allOff.drawCalls} -> ${allOn.drawCalls}`)
} finally {
  await configure({}, 6)
  // Give the controls their update back, then reset() puts the player at the start.
  js('(() => { delete __controls.update; __resolution.setEnabled(true); __world.setTerrain(__world.defaultTerrain); __player.reset(); document.querySelector("pre").style.display = "block"; return true })()')
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
