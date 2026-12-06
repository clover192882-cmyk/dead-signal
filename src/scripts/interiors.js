import config from '../configs/world.json'
import { AIR, CHURCH_STONE, CONCRETE, CRATE, FLOOR, MATTRESS, METAL, PLANKS, RUBBLE, SHELF } from './blocks.js'
import { hash2 } from './noise.js'

// Rooms, floors and stairs inside the block-built buildings, as pure functions of the
// building's plan and the position inside it (lx, lz from its back-left corner, relY from
// the ground floor). Seed streams used (added to terrain.seed): 2200-2204.
//
// Layout of a building's height, from the floor up:
//   storey k has 3 air layers at relY 4k, 4k+1, 4k+2 and a floor slab at relY 4k+3
//   (the top storey has no slab above it, the roof is there instead).
// Wall windows in buildings.js line up with this: windows at relY%4 = 1 and 2.
const seed = config.terrain.seed
export const STORY = 4

const RESIDENTIAL = new Set(['house', 'rowhouse', 'apartment'])

const PALETTES = {
  house: ['bed', 'shelf', 'crate', 'rubble'],
  rowhouse: ['bed', 'shelf', 'crate', 'rubble'],
  apartment: ['bed', 'shelf', 'rubble', 'crate'],
  office: ['desk', 'shelf', 'desk', 'rubble'],
  skyscraper: ['desk', 'shelf', 'desk', 'rubble'],
  shop: ['shelf', 'crate', 'desk', 'shelf'],
  warehouse: ['crate', 'shelf', 'crate', 'crate'],
  factory: ['machine', 'crate', 'machine', 'rubble'],
  hospital: ['bed', 'bed', 'rubble', 'shelf'],
  school: ['desk', 'desk', 'shelf', 'rubble'],
}

const roll = (site, a, b, n) => hash2(site.cellX * 131 + a, site.cellZ * 137 + b, seed + 2200 + n)

// Number of floor slabs: one between each pair of storeys. A slab needs three air layers above it.
export const slabCount = (site) => (site.height >= 7 && site.name !== 'church' ? Math.floor((site.height - 7) / STORY) + 1 : 0)

// A two-wide stair climbs each storey in four steps (one block each, which the player
// walks up by jumping). Storeys alternate between the back rows 1-2 (running +x) and
// rows 3-4 (running -x), so the top of one flight sits right next to the foot of the next.
// The slab above the first three steps is left open, so a jump up each step has headroom,
// and the top step is itself the last block of the slab.
function stairBlock(site, lx, lz, relY) {
  const k = Math.floor(relY / STORY)
  if (k >= slabCount(site)) return null
  const first = k % 2 === 0 ? 1 : 3
  if (lz < first || lz > first + 1 || lx < 1 || lx > 4) return null
  const step = k % 2 === 0 ? lx - 1 : 4 - lx
  const t = relY - k * STORY
  if (t <= step) return PLANKS
  if (t === 3 && step <= 2) return AIR
  return null
}

// Partition walls give each storey a hall at the front and rooms behind it.
function partition(site, lx, lz, t) {
  if (site.name === 'warehouse' || site.name === 'factory') return null
  const centre = Math.floor(site.width / 2)
  const partZ = Math.min(site.depth - 6, 6 + Math.floor(roll(site, 0, 0, 1) * 2))
  const wall = RESIDENTIAL.has(site.name) ? PLANKS : CONCRETE
  let block = null
  if (site.name === 'school') {
    // Separate a back-right cafeteria from the classrooms while keeping the front hall open.
    if (lx === 11 && lz >= 1 && lz <= 9) block = CONCRETE
    if (lz === 9 && lx >= 11 && lx < site.width - 1) block = CONCRETE
    if (block !== null) return t >= 3 ? AIR : block
  }
  if (lz === partZ && lx >= 5) block = lx >= centre - 1 && lx <= centre + 1 ? AIR : wall
  else if (lx === centre + 2 && lz >= 1 && lz < partZ) block = lz === 2 || lz === 3 ? AIR : wall
  if (block === null) return null
  return t >= 3 ? AIR : block
}

// One piece of furniture in a 3 x 3 module, at local cell (u, v) and height t.
function piece(kind, u, v, t, r) {
  switch (kind) {
    case 'shelf': return u === 0 && t < 2 ? SHELF : AIR
    case 'bed': return u === 1 && v < 2 && t === 0 ? MATTRESS : AIR
    case 'crate':
      if (u === 1 && v === 1 && t < (r < 0.4 ? 2 : 1)) return CRATE
      return u === 0 && v === 1 && t === 0 && r > 0.6 ? CRATE : AIR
    case 'desk': return v === 1 && u < 2 && t === 0 ? PLANKS : AIR
    case 'machine': return u < 2 && v < 2 && t < 2 ? METAL : AIR
    case 'rubble':
      if (u === 1 && v === 1 && t === 0) return RUBBLE
      return u === 0 && v === 1 && t === 0 && r < 0.5 ? RUBBLE : AIR
    default: return AIR
  }
}

function room(site, lx, lz, t, k) {
  const centre = Math.floor(site.width / 2)
  if (site.name === 'church') {
    // Keep the central aisle clear, with rows of pews on both sides and a stone altar at the back.
    if (Math.abs(lx - centre) <= 1) return t === 0 && lz <= 2 && lz >= 1 ? CHURCH_STONE : AIR
    const pew = lz >= 5 && lz <= site.depth - 8 && lz % 2 === 1 && Math.abs(lx - centre) >= 2 && Math.abs(lx - centre) <= 5
    return t === 0 && pew ? PLANKS : AIR
  }
  // Keep the stairs and the path from the front door to the chest clear.
  if (slabCount(site) > 0 && lx <= 5 && lz <= 5) return AIR
  if (k === 0 && Math.abs(lx - centre) <= 2 && lz >= Math.floor(site.depth / 2)) return AIR
  const wall = partition(site, lx, lz, t)
  if (wall !== null) return wall
  if (site.name === 'school' && k === 0) {
    // Cafeteria: serving counter, dining tables and benches in the back-right wing.
    if (lx >= 12 && lx <= 19 && lz >= 2 && lz <= 8) {
      if (lz === 2 && lx >= 13 && lx <= 18 && t <= 1) return METAL
      const table = (lx === 14 || lx === 17) && (lz === 4 || lz === 7)
      if (table && t <= 1) return PLANKS
      if (t === 0 && (lx === 13 || lx === 15 || lx === 16 || lx === 18) && (lz === 4 || lz === 7)) return PLANKS
      return AIR
    }
    // Assembly hall: wide clear centre aisle with low benches along each side and a small stage.
    if (lx >= 2 && lx <= 18 && lz >= 11 && lz <= 18) {
      const benchRow = lz === 13 || lz === 15 || lz === 17
      if (t === 0 && benchRow && (lx >= 4 && lx <= 7 || lx >= 14 && lx <= 17)) return PLANKS
      if (t === 0 && lz === 11 && lx >= 14 && lx <= 16) return PLANKS
      if (t === 1 && lz === 11 && lx === 15) return PLANKS
      return AIR
    }
  }
  const palette = PALETTES[site.name] ?? PALETTES.house
  const index = Math.floor(roll(site, Math.floor((lx - 1) / 3) * 7 + k, Math.floor((lz - 1) / 3) * 5 + 1, 3) * palette.length * 1.6)
  if (index >= palette.length) return AIR
  return piece(palette[index], (lx - 1) % 3, (lz - 1) % 3, t, roll(site, lx, lz, 4))
}

// The block inside a building (not on its outer wall, floor or roof).
export function interiorBlock(site, lx, lz, relY) {
  const stair = stairBlock(site, lx, lz, relY)
  if (stair !== null) return stair
  const k = Math.floor(relY / STORY)
  const t = relY - k * STORY
  if (t === 3 && k < slabCount(site)) return FLOOR
  return room(site, lx, lz, t, k)
}
