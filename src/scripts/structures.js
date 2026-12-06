import { Group } from 'three'
import config from '../configs/world.json'
import { LOG, LEAVES, SAND, WATER } from './blocks.js'
import { createChest } from './chest.js'
import { BUILDING_CELL } from './buildings.js'
import { hash2 } from './noise.js'
import { buildingSiteAt, isBridge, roadAt, roadCenterX, roadCenterZ, roadHalf, roadHeight, surfaceHeight, terrainBlock } from './terrain.js'

// Traffic: a grid cell is CELL blocks along the road and can hold a car in each of two lanes.
const CELL = 28
const CAR_CHANCE = 0.78
const LANE = 0.5 // a lane's centre line, as a fraction of the road's half width

function crossesTestArea(x, z, radius) {
  const a = config.testArea
  return x + radius >= a.x0 - 4 && x - radius <= a.x1 + 4 && z + radius >= a.z0 - 4 && z - radius <= a.z1 + 4
}

function vehicleGround(x, z, width, depth) {
  if (crossesTestArea(x, z, Math.max(width, depth) / 2) || !roadAt(x, z)) return null
  const points = [[x, z], [x - width / 2, z - depth / 2], [x + width / 2, z - depth / 2], [x - width / 2, z + depth / 2], [x + width / 2, z + depth / 2]]
  const cells = points.map(([px, pz]) => [Math.floor(px), Math.floor(pz)])
  // Dry road only: no beach or river, except where the road is carried over the water on a bridge.
  if (cells.some(([px, pz]) => !isBridge(px, pz) && surfaceHeight(px, pz) <= config.terrain.waterLevel + 2)) return null
  const heights = cells.map(([px, pz]) => roadHeight(px, pz))
  if (Math.max(...heights) - Math.min(...heights) > 1) return null
  if (cells.some(([px, pz]) => [LOG, LEAVES, WATER, SAND].includes(terrainBlock(px, roadHeight(px, pz), pz)))) return null
  return Math.max(...heights)
}

function vehicleBounds(x, y, z, width, height, depth, rotation) {
  const halfX = (Math.abs(Math.cos(rotation)) * width + Math.abs(Math.sin(rotation)) * depth) / 2
  const halfZ = (Math.abs(Math.sin(rotation)) * width + Math.abs(Math.cos(rotation)) * depth) / 2
  return { minX: x - halfX, maxX: x + halfX, minY: y, maxY: y + height, minZ: z - halfZ, maxZ: z + halfZ }
}

export function buildChunkEnvironment(cx, cz, carModels = []) {
  const group = new Group(), chests = [], collisionBoxes = [], vehicles = []
  const size = config.chunkSize
  const minBuildX = Math.floor((cx * size - BUILDING_CELL) / BUILDING_CELL)
  const maxBuildX = Math.floor(((cx + 1) * size + BUILDING_CELL) / BUILDING_CELL)
  const minBuildZ = Math.floor((cz * size - BUILDING_CELL) / BUILDING_CELL)
  const maxBuildZ = Math.floor(((cz + 1) * size + BUILDING_CELL) / BUILDING_CELL)
  for (let cellX = minBuildX; cellX <= maxBuildX; cellX++) for (let cellZ = minBuildZ; cellZ <= maxBuildZ; cellZ++) {
    const site = buildingSiteAt(cellX, cellZ)
    if (site) {
      const ownerX = Math.floor(site.x / size), ownerZ = Math.floor(site.z / size)
      if (ownerX === cx && ownerZ === cz) {
        const chest = createChest()
        // Put the loot just inside the +Z doorway so it is reachable from the entrance.
        const chestX = site.x, chestZ = site.z + 1
        chest.group.position.set(chestX, site.baseY, chestZ)
        group.add(chest.group); chest.id = `chest:${cellX},${cellZ}`; chests.push(chest)
        collisionBoxes.push({ minX: chestX - .47, maxX: chestX + .47, minY: site.baseY, maxY: site.baseY + .78, minZ: chestZ - .4, maxZ: chestZ + .4 })
      }
    }
  }

  const seed = config.terrain.seed
  const minCellX = Math.floor((cx * size - CELL) / CELL), maxCellX = Math.floor(((cx + 1) * size + CELL) / CELL)
  const minCellZ = Math.floor((cz * size - CELL) / CELL), maxCellZ = Math.floor(((cz + 1) * size + CELL) / CELL)
  const placed = []
  for (let cellX = minCellX; cellX <= maxCellX; cellX++) for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
    if (!carModels.length) break
    // One candidate per lane per grid cell, aligned with either axis of the road grid.
    for (const lane of [0, 1]) {
      const salt = lane * 977
      if (hash2(cellX + salt, cellZ, seed + 1310) >= CAR_CHANCE) continue
      const alongX = hash2(cellX, cellZ + salt, seed + 1315) >= .5
      // The traffic direction of a lane is fixed, so one side drives each way.
      const forward = lane === 0
      const modelIndex = Math.floor(hash2(cellX + salt, cellZ, seed + 1312) * carModels.length)
      const model = carModels[modelIndex]
      const { width, height, depth, minY } = model.userData.size
      const slide = Math.floor(hash2(cellX + salt, cellZ, seed + 1313) * 13) - 6
      let x, z, rotation
      if (alongX) {
        const roadCell = Math.round((cellZ * CELL + CELL / 2) / config.roads.spacing)
        const roadZ = roadCenterZ(roadCell)
        if (Math.floor(roadZ / CELL) !== cellZ) continue
        x = cellX * CELL + CELL / 2 + slide
        z = roadZ + (lane === 0 ? -1 : 1) * roadHalf(roadCell) * LANE
        rotation = forward ? Math.PI / 2 : -Math.PI / 2
      } else {
        const roadCell = Math.round((cellX * CELL + CELL / 2) / config.roads.spacing)
        const roadX = roadCenterX(roadCell)
        if (Math.floor(roadX / CELL) !== cellX) continue
        x = roadX + (lane === 0 ? -1 : 1) * roadHalf(roadCell) * LANE
        z = cellZ * CELL + CELL / 2 + slide
        rotation = forward ? Math.PI : 0
      }
      // Leave the crossings open: nothing parks closer to the cross road than its own half length.
      const crossCell = Math.round((alongX ? x : z) / config.roads.spacing)
      const crossRoad = alongX ? roadCenterX(crossCell) : roadCenterZ(crossCell)
      if (Math.abs((alongX ? x : z) - crossRoad) < depth / 2 + roadHalf(crossCell) + 3) continue
      if (Math.floor(x / size) !== cx || Math.floor(z / size) !== cz) continue
      const ground = vehicleGround(x, z, width, depth)
      if (ground === null) continue
      const bounds = vehicleBounds(x, ground + minY, z, width, height, depth, rotation)
      // Neighbouring candidates in the same lane can be close: skip any that would overlap.
      if (placed.some((o) => bounds.minX < o.maxX && bounds.maxX > o.minX && bounds.minZ < o.maxZ && bounds.maxZ > o.minZ)) continue
      placed.push(bounds)
      // Drawn by the world as one instanced mesh per model (see World.addVehicles).
      vehicles.push({ model: modelIndex, x, y: ground, z, rotation })
      collisionBoxes.push(bounds)
    }
  }
  return { group, chests, collisionBoxes, vehicles }
}
