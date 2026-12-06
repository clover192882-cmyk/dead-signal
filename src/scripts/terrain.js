import world from '../configs/world.json'
import { AIR, CONCRETE, DIRT, GRASS, LAMP_HEAD, LAMP_POST, LEAVES, LOG, SAND, SHORT_GRASS, SIDEWALK, STONE, TALL_GRASS, WATER } from './blocks.js'
import { fbm, hash2 } from './noise.js'
import { BUILDING_CELL, buildingBlockAt, buildingPlansForCell, porchBlock } from './buildings.js'
import { roadDebris, roadSurface, streetProp } from './city.js'

// Everything here is a pure function of the seed and world coordinates, so any
// chunk can be generated on its own and neighbours always agree on the border.
const { groundHeight, tree, terrain, testArea } = world
const { waterLevel, river } = terrain
const roads = world.roads

// Results are cached per column / tree cell, because the same column is asked for once per
// block height. The caches are emptied when they get large, so memory stays bounded.
const CACHE_LIMIT = 60000
const columnCache = new Map()
const treeCache = new Map()
const buildingCache = new Map()
const cached = (cache, key, compute) => {
  let value = cache.get(key)
  if (value === undefined) {
    if (cache.size >= CACHE_LIMIT) cache.clear()
    value = compute()
    cache.set(key, value)
  }
  return value
}
const keyOf = (x, z) => x * 4194304 + z

export const roadCenterX = (cell) => cell * roads.spacing + Math.round((hash2(cell, 0, terrain.seed + roads.seedOffset) - 0.5) * roads.jitter)
export const roadCenterZ = (cell) => cell * roads.spacing + Math.round((hash2(0, cell, terrain.seed + roads.seedOffset + 1) - 0.5) * roads.jitter)

// Every avenueEvery-th road of the grid is a wide avenue, the ones between are streets.
const isAvenue = (cell) => ((cell % roads.avenueEvery) + roads.avenueEvery) % roads.avenueEvery === 0
export const roadHalf = (cell) => (isAvenue(cell) ? roads.avenueWidth : roads.width) / 2

// Roads form a seeded, connected grid. Their surface follows the generated terrain.
export function roadAt(x, z, margin = 0) {
  if (!roads?.enabled || distanceToArea(x, z) <= roads.testAreaClearance) return false
  const cx = Math.round(x / roads.spacing)
  const cz = Math.round(z / roads.spacing)
  return Math.abs(x - roadCenterX(cx)) <= roadHalf(cx) + margin ||
    Math.abs(z - roadCenterZ(cz)) <= roadHalf(cz) + margin
}

// The road's own surface block (paint, cracks) at a road column.
function roadSurfaceAt(x, z) {
  const cx = Math.round(x / roads.spacing), cz = Math.round(z / roads.spacing)
  return roadSurface(x, z, roadCenterX(cx), roadCenterZ(cz), roadHalf(cx), roadHalf(cz))
}
function roadDebrisAt(x, z) {
  const cx = Math.round(x / roads.spacing), cz = Math.round(z / roads.spacing)
  return roadDebris(x, z, roadCenterX(cx), roadCenterZ(cz), roadHalf(cx), roadHalf(cz))
}

// Smooth hills, before any river is carved. Not rounded, so it can be combined with the river.
// The city centre stands on a level plateau, so the street grid there is flat. Around it the
// hills ease back in over core.falloff blocks (a smoothstep, so the extra slope stays small
// enough that every step is still one block).
function coreWeight(x, z) {
  const d = Math.hypot(x, z)
  if (d <= world.core.radius) return 1
  if (d >= world.core.radius + world.core.falloff) return 0
  const t = (d - world.core.radius) / world.core.falloff
  return 1 - t * t * (3 - 2 * t)
}

function hillHeight(x, z) {
  const n = fbm(x / terrain.scale, z / terrain.scale, terrain.seed, terrain.octaves)
  const hill = terrain.baseHeight + (n - 0.5) * 2 * terrain.amplitude
  const w = coreWeight(x, z)
  return w === 0 ? hill : hill + (world.core.level - hill) * w
}

// How far this column is from the middle of a river, in noise units (0 = on the river's
// centre line). Rivers run where a slow noise crosses its midpoint, so they are long, wind
// about, and join up or end where the noise flattens out.
function riverDistance(x, z) {
  return Math.abs(fbm(x / river.scale, z / river.scale, terrain.seed + river.seedOffset, 2) - 0.5)
}

// The ground height before the test area is applied: the hills, cut down to a river bed
// wherever a river runs. The bed rises at river.slope blocks per noise unit, which is slow
// enough that neighbouring columns never differ by more than one block, so every bank can
// be climbed by jumping. Rounding the smaller of two such smooth heights keeps that true.
function naturalHeight(x, z) {
  return Math.floor(Math.min(hillHeight(x, z), river.bed + river.slope * riverDistance(x, z)))
}

// The test area (walls and stairs for trying out movement) sits on flat ground at
// the natural height of its middle.
const areaLevel = naturalHeight(
  Math.round((testArea.x0 + testArea.x1) / 2),
  Math.round((testArea.z0 + testArea.z1) / 2),
)

// How many blocks outside the test area this column is (0 = inside).
function distanceToArea(x, z) {
  const dx = Math.max(testArea.x0 - x, 0, x - testArea.x1)
  const dz = Math.max(testArea.z0 - z, 0, z - testArea.z1)
  return Math.max(dx, dz)
}

// Y of the first air block above the ground at this column (the ground surface).
// Around the test area the ground eases back to the natural height by at most one
// block per column, so the edge never makes a cliff.
export function surfaceHeight(x, z) {
  return cached(columnCache, keyOf(x, z), () => {
    const d = distanceToArea(x, z)
    if (d === 0) return areaLevel
    return Math.min(areaLevel + d, Math.max(areaLevel - d, naturalHeight(x, z)))
  })
}

// Roads that meet a river cross it on a bridge: a deck one block above the water, a rail along each
// edge, a lamp every ten blocks and a pier under the rail every six. The deck is walked on at
// BRIDGE_Y + 1, the same level as the lowest bank, so it can be stepped onto from either side.
export const BRIDGE_Y = waterLevel
export const isBridge = (x, z) => surfaceHeight(x, z) < waterLevel && roadAt(x, z, 2)
// Height a vehicle stands at on this road column (the deck on a bridge, otherwise the ground).
export const roadHeight = (x, z) => (isBridge(x, z) ? BRIDGE_Y + 1 : surfaceHeight(x, z))

function bridgeBlock(x, y, z, ground) {
  if (ground >= waterLevel || y > BRIDGE_Y + 4 || !roadAt(x, z, 2)) return null
  const outer = !roadAt(x, z, 1)
  const onRoad = roadAt(x, z)
  if (y === BRIDGE_Y) return onRoad ? roadSurfaceAt(x, z) : SIDEWALK
  if (outer && y < BRIDGE_Y && (x + z) % 6 === 0) return CONCRETE
  if (!outer) return null
  if (y === BRIDGE_Y + 1) return CONCRETE
  if ((x + z) % 10 === 0 && y <= BRIDGE_Y + 3) return LAMP_POST
  if ((x + z) % 10 === 0 && y === BRIDGE_Y + 4) return LAMP_HEAD
  return null
}

export function buildingSiteAt(cellX, cellZ) {
  return cached(buildingCache, keyOf(cellX, cellZ), () => {
    for (const plan of buildingPlansForCell(cellX, cellZ)) {
      const hx = Math.floor(plan.width / 2)
      const hz = Math.floor(plan.depth / 2)
      if (roadAt(plan.x, plan.z, Math.max(hx, hz) + 1)) continue
      const points = [[plan.x, plan.z], [plan.x - hx, plan.z - hz], [plan.x + hx, plan.z - hz], [plan.x - hx, plan.z + hz], [plan.x + hx, plan.z + hz]]
      const heights = points.map(([x, z]) => surfaceHeight(x, z))
      if (Math.max(...heights) - Math.min(...heights) > 3) continue
      const minX = plan.x - Math.floor(plan.width / 2)
      const minZ = plan.z - Math.floor(plan.depth / 2)
      let touchesWaterOrBeach = false
      let minGround = Infinity
      let maxGround = -Infinity
      for (let lx = 0; lx < plan.width && !touchesWaterOrBeach; lx++) {
        for (let lz = 0; lz < plan.depth; lz++) {
          const ground = surfaceHeight(minX + lx, minZ + lz)
          minGround = Math.min(minGround, ground)
          maxGround = Math.max(maxGround, ground)
          if (ground <= waterLevel + 1) {
            touchesWaterOrBeach = true
            break
          }
        }
      }
      if (touchesWaterOrBeach) continue
      if (plan.name === 'schoolField' && maxGround - minGround > 3) continue
      // The floor is level with the street at the front door, so you walk straight in. On a slope
      // the low side gets a foundation under the floor, and the high side is cut into the hill.
      const baseY = plan.name === 'schoolField' ? maxGround : surfaceHeight(plan.x, plan.z + hz + 1)
      const availableHeight = world.chunkHeight - baseY - 2
      if (availableHeight < Math.min(plan.height, 6) + (plan.roofRise ?? 0)) continue
      if (points.some(([x, z]) => {
        return roadAt(x, z)
      })) continue
      const roofRise = plan.roofRise ?? 0
      return { ...plan, baseY, height: Math.min(plan.height, availableHeight - roofRise), roofRise }
    }
    return null
  })
}

function buildingBlock(x, y, z) {
  const cx = Math.floor(x / BUILDING_CELL)
  const cz = Math.floor(z / BUILDING_CELL)
  // Check neighbouring cells because candidate buildings can cross a cell edge.
  for (let bx = cx - 1; bx <= cx + 1; bx++) for (let bz = cz - 1; bz <= cz + 1; bz++) {
    const site = buildingSiteAt(bx, bz)
    if (!site || y > site.baseY + site.height + Math.max(site.roofRise ?? 0, site.extraHeight ?? 0, site.name === 'school' ? 3 : 0, site.name === 'hospital' ? 1 : 0)) continue
    const ground = surfaceHeight(x, z)
    const minX = site.x - Math.floor(site.width / 2)
    const minZ = site.z - Math.floor(site.depth / 2)
    const outside = x < minX || x >= minX + site.width || z < minZ || z >= minZ + site.depth
    if (outside && ground <= waterLevel + 1) continue
    const porch = porchBlock(site, x, y, z, ground)
    if (porch !== null) return porch
    if (y < site.baseY - 1) {
      const floor = buildingBlockAt(site, x, site.baseY - 1, z)
      if (floor !== null && y >= surfaceHeight(x, z)) return STONE
      continue
    }
    const block = buildingBlockAt(site, x, y, z, ground)
    if (block !== null) return block
  }
  return null
}

// Ground that is low enough to be at or just above the water gets a sand beach.
const isBeach = (ground) => ground <= waterLevel + 1

function wallHeight(x, z) {
  let height = 0
  for (const w of testArea.walls) {
    if (x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1) height = Math.max(height, w.height)
  }
  return height
}

// Is this column inside a building, or in the strip in front of its door (the porch and the
// path to the street), with a margin around both? Trees keep out of these.
function nearBuilding(x, z, margin) {
  const cellX = Math.floor(x / BUILDING_CELL)
  const cellZ = Math.floor(z / BUILDING_CELL)
  for (let bx = cellX - 1; bx <= cellX + 1; bx++) for (let bz = cellZ - 1; bz <= cellZ + 1; bz++) {
    const site = buildingSiteAt(bx, bz)
    if (!site) continue
    const minX = site.x - Math.floor(site.width / 2) - margin
    const maxX = site.x - Math.floor(site.width / 2) + site.width - 1 + margin
    const minZ = site.z - Math.floor(site.depth / 2) - margin
    const frontZ = site.z - Math.floor(site.depth / 2) + site.depth - 1
    // The footprint, and the strip in front of the door (12 blocks deep, as wide as the porch).
    if (x >= minX && x <= maxX && z >= minZ && z <= frontZ + margin) return true
    const doorStart = site.x - Math.floor(site.width / 2) + Math.floor((site.width - site.doorWidth) / 2)
    if (x >= doorStart - 2 - margin && x <= doorStart + site.doorWidth + 1 + margin && z > frontZ && z <= frontZ + 12) return true
  }
  return false
}

// At most one tree per cell (treeCell x treeCell blocks), at a seeded spot inside it, on dry
// grass only (not on sand or in water). Returns { x, z, ground } or null.
function treeInCell(cx, cz) {
  return cached(treeCache, keyOf(cx, cz), () => {
    if (hash2(cx, cz, terrain.seed + 7) >= terrain.treeChance) return null
    const x = cx * terrain.treeCell + Math.floor(hash2(cx, cz, terrain.seed + 8) * terrain.treeCell)
    const z = cz * terrain.treeCell + Math.floor(hash2(cx, cz, terrain.seed + 9) * terrain.treeCell)
    if (distanceToArea(x, z) <= 3) return null // keep the test area clear
    if (roadAt(x, z, tree.leafRadius)) return null
    if (nearBuilding(x, z, tree.leafRadius)) return null
    const ground = surfaceHeight(x, z)
    if (isBeach(ground)) return null
    return { x, z, ground }
  })
}

function treeBlock(x, y, z) {
  const r = tree.leafRadius
  const cell = terrain.treeCell
  const cx = Math.floor(x / cell)
  const cz = Math.floor(z / cell)
  // A leaf can belong to a tree in a neighbouring cell, so look at all nine.
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      const t = treeInCell(i, j)
      if (!t) continue
      const dx = x - t.x
      const dz = z - t.z
      if (Math.abs(dx) > r || Math.abs(dz) > r) continue
      const top = t.ground + tree.trunkHeight // first y above the trunk
      if (dx === 0 && dz === 0 && y >= t.ground && y < top) return LOG
      // Two wide leaf layers around the upper trunk, then a smaller cap.
      if (y >= top - 2 && y <= top - 1) {
        const corner = Math.abs(dx) === r && Math.abs(dz) === r
        if (!corner && !(dx === 0 && dz === 0)) return LEAVES
      }
      if (y >= top && y <= top + 1 && Math.abs(dx) + Math.abs(dz) <= 1) return LEAVES
    }
  }
  return AIR
}

// Short or tall grass on a dry grass block, chosen by a seeded random number per column.
function plantBlock(x, z) {
  const roll = hash2(x, z, terrain.seed + 20)
  if (roll < terrain.tallGrassChance) return TALL_GRASS
  if (roll < terrain.tallGrassChance + terrain.shortGrassChance) return SHORT_GRASS
  return AIR
}

export function terrainBlock(x, y, z) {
  const structure = buildingBlock(x, y, z)
  if (structure !== null) return structure
  const ground = surfaceHeight(x, z)
  if (y < ground) {
    // A road keeps its surface across a beach. Only the river bed itself is left bare, under a bridge.
    if (y === ground - 1 && ground >= waterLevel && roadAt(x, z, 2)) {
      return roadAt(x, z) ? roadSurfaceAt(x, z) : SIDEWALK
    }
    // Beaches and river beds are sand (three blocks deep), everything else is dirt with grass on top.
    if (isBeach(ground)) return y >= ground - 3 ? SAND : DIRT
    if (y === ground - 1) {
      if (roadAt(x, z)) return roadSurfaceAt(x, z)
      // A two block pavement runs along both sides of every road.
      return roadAt(x, z, 2) ? SIDEWALK : GRASS
    }
    return DIRT
  }
  const bridge = bridgeBlock(x, y, z, ground)
  if (bridge !== null) return bridge
  // Ground below the water level fills with water up to it: rivers, and lakes in low basins.
  if (y < waterLevel) return WATER
  if (y < ground + 5 && distanceToArea(x, z) === 0 && y < ground + wallHeight(x, z)) return STONE
  const above = treeBlock(x, y, z)
  if (above !== AIR) return above
  // Grass grows only on the dry grass blocks, not on sand, and keeps off the test area.
  if (y >= ground && !isBeach(ground) && distanceToArea(x, z) > 0) {
    if (roadAt(x, z)) {
      return y === ground ? roadDebrisAt(x, z) : AIR
    }
    // Lamp posts, bins and crates stand on the pavement. Grass only grows beyond it.
    if (roadAt(x, z, 2)) return streetProp(x, z, y - ground, !roadAt(x, z, 1))
    if (y === ground) return plantBlock(x, z)
  }
  return AIR
}

// The old flat world (grass at y=19, one tree at 4,4). The dev tests use it
// because their expected numbers depend on known flat ground.
export function flatTerrainBlock(x, y, z) {
  if (y < groundHeight - 1) return DIRT
  if (y === groundHeight - 1) return GRASS
  const dx = x - 4
  const dz = z - 4
  const top = groundHeight + tree.trunkHeight
  const r = tree.leafRadius
  if (dx === 0 && dz === 0 && y < top) return LOG
  if (y >= top - 2 && y <= top - 1) {
    const corner = Math.abs(dx) === r && Math.abs(dz) === r
    if (Math.abs(dx) <= r && Math.abs(dz) <= r && !corner && !(dx === 0 && dz === 0)) return LEAVES
  }
  if (y >= top && y <= top + 1 && Math.abs(dx) + Math.abs(dz) <= 1) return LEAVES
  return AIR
}
