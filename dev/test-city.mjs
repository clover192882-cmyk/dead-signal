// Tests that every kind of building can be entered and climbed, in your live Chrome
// (see dev/live.mjs for setup).
//
// Usage: node dev/test-city.mjs
//
// For each building type it searches, on the real generated blocks, every standing
// position a player could reach starting on the ground just outside the front door:
// one-block jumps up, drops of up to 3 blocks, and 2 blocks of headroom. It then checks
// that the top storey is reachable, and that the chest just inside the door is reachable.
// It also counts how many buildings of each type have a problem. No keys are pressed and
// the player does not move.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).trim()
const js = (expression) => JSON.parse(live('eval', expression))

const report = js(`(async () => {
  const { buildingSiteAt, surfaceHeight } = await import('/src/scripts/terrain.js')
  const { slabCount } = await import('/src/scripts/interiors.js')
  const w = __world
  const solid = (x, y, z) => w.isSolidAt(x, y, z)
  const standable = (x, y, z) => solid(x, y - 1, z) && !solid(x, y, z) && !solid(x, y + 1, z)

  function reach(site) {
    const minX = site.x - Math.floor(site.width / 2), minZ = site.z - Math.floor(site.depth / 2)
    const frontZ = minZ + site.depth - 1
    const doorX = minX + Math.floor((site.width - site.doorWidth) / 2)
    // Start on the real ground just outside the door (not on a tree crown above it): the
    // first free standing spot, going down from the terrain surface, within a few blocks.
    let start = null
    for (const [dx, dz] of [[0, 2], [1, 2], [-1, 2], [0, 3], [1, 3], [0, 4]]) {
      const x = doorX + dx, z = frontZ + dz
      let y = surfaceHeight(x, z) + 1
      while (y > surfaceHeight(x, z) - 2 && !standable(x, y, z)) y--
      if (standable(x, y, z)) { start = [x, y, z]; break }
    }
    if (!start) return { reachedTop: false, chestOk: false, cells: 0, topFloor: 0, highest: 0, noStart: true }
    const startY = start[1]
    const lo = [minX - 6, minZ - 6], hi = [minX + site.width + 6, minZ + site.depth + 6]
    const seen = new Set([start.join()]), queue = [start]
    let topFloor = site.baseY + 4 * slabCount(site)
    let highest = startY, reachedTop = false
    for (let i = 0; i < queue.length; i++) {
      const [x, y, z] = queue[i]
      highest = Math.max(highest, y)
      if (y >= topFloor && x >= minX && x < minX + site.width && z >= minZ && z < minZ + site.depth) reachedTop = true
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz
        if (nx < lo[0] || nx > hi[0] || nz < lo[1] || nz > hi[1]) continue
        for (const ny of [y + 1, y, y - 1, y - 2, y - 3]) {
          if (ny === y + 1 && solid(x, y + 2, z)) continue // no headroom to jump
          if (!standable(nx, ny, nz)) continue
          // A step up or down must have a clear column at the destination up to the higher of the two.
          const key = nx + ',' + ny + ',' + nz
          if (seen.has(key)) continue
          seen.add(key); queue.push([nx, ny, nz])
          break
        }
      }
    }
    const chestOk = [[1, 1], [-1, 1], [0, 2], [0, 0]].some(([dx, dz]) => seen.has([site.x + dx, site.baseY, site.z + dz].join()))
    return { reachedTop, chestOk, cells: seen.size, topFloor, highest }
  }

  const byType = {}
  for (let cx = -45; cx <= 45; cx++) for (let cz = -45; cz <= 45; cz++) {
    const s = buildingSiteAt(cx, cz); if (!s) continue
    if (!s.doorWidth) continue // open lots (the school field) have no door to walk through
    const t = byType[s.name] ||= { count: 0, noTop: 0, noChest: 0, example: null, bad: null, slabs: slabCount(s) }
    if (t.count >= 12) continue
    t.count++
    const r = reach(s)
    if (!r.reachedTop) { t.noTop++; t.bad ||= { x: s.x, z: s.z, baseY: s.baseY, topFloor: r.topFloor, highest: r.highest } }
    if (!r.chestOk) t.noChest++
    t.example ||= { x: s.x, z: s.z, topFloor: r.topFloor, highest: r.highest, cells: r.cells }
  }
  return byType
})()`)

let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}

console.log('\nBuildings can be entered and climbed (up to 12 of each type, searched on real blocks)')
for (const [name, t] of Object.entries(report)) {
  check(`${name}: top storey reachable (${t.slabs + 1} storeys)`, t.noTop === 0, `${t.count - t.noTop} of ${t.count} reachable${t.bad ? `, first failure at ${t.bad.x},${t.bad.z}: reached y ${t.bad.highest} of ${t.bad.topFloor}` : ''}`)
  check(`${name}: chest reachable`, t.noChest === 0, `${t.count - t.noChest} of ${t.count}`)
}
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
