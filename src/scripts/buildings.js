import config from '../configs/world.json'
import { AIR, AWNING, BOARDS, CHURCH_STONE, CRATE, FUEL_SIGN, LAMP_HEAD, LAMP_POST, LOG, LEAVES, MARKET_SIGN, PLANKS, PLAZA, SHELF, STAINED_GLASS, BRICK, CONCRETE, DARK_CONCRETE, FLOOR, GLASS, GRAFFITI, GRASS, HOSPITAL_PANEL, HOSPITAL_SIGN, INDUSTRIAL_WALL, LOADING_DOOR, METAL, ROOF, ROOF_STAIR_DOWN, ROOF_STAIR_UP, RUST_ROOF, SCHOOL_BRICK, SCHOOL_FIELD_LINE, SCHOOL_SIGN, SIGN, STUCCO, TILE_ROOF, TIMBER } from './blocks.js'
import { hash2 } from './noise.js'
import { interiorBlock } from './interiors.js'

export const BUILDING_CELL = 24
const districtSize = config.districts.sizeInLots
const TYPES = {
  house: { name: 'house', width: 16, depth: 15, height: 5, roofRise: 10, doorWidth: 1, wall: TIMBER, roof: TILE_ROOF },
  rowhouse: { name: 'rowhouse', width: 19, depth: 17, height: 7, roofRise: 11, doorWidth: 1, wall: BRICK, roof: TILE_ROOF },
  apartment: { name: 'apartment', width: 20, depth: 18, height: 16, doorWidth: 2, wall: STUCCO, roof: ROOF },
  office: { name: 'office', width: 21, depth: 19, height: 25, doorWidth: 3, wall: DARK_CONCRETE, roof: TILE_ROOF },
  skyscraper: { name: 'skyscraper', width: 21, depth: 20, height: 37, doorWidth: 3, wall: DARK_CONCRETE, roof: RUST_ROOF },
  shop: { name: 'shop', width: 18, depth: 16, height: 7, doorWidth: 2, wall: STUCCO, roof: RUST_ROOF },
  warehouse: { name: 'warehouse', width: 19, depth: 18, height: 9, doorWidth: 3, wall: METAL, roof: RUST_ROOF },
  factory: { name: 'factory', width: 19, depth: 18, height: 12, doorWidth: 3, wall: INDUSTRIAL_WALL, roof: RUST_ROOF },
  hospital: { name: 'hospital', width: 21, depth: 20, height: 10, doorWidth: 3, wall: HOSPITAL_PANEL, roof: ROOF, sign: HOSPITAL_SIGN },
  school: { name: 'school', width: 21, depth: 20, height: 9, doorWidth: 3, wall: SCHOOL_BRICK, roof: TILE_ROOF, sign: SCHOOL_SIGN },
  schoolField: { name: 'schoolField', width: 22, depth: 22, height: 0, wall: GRASS, roof: GRASS },
  // A stone church: tall stained-glass windows, a nave with pews and a steeple over the front.
  church: { name: 'church', width: 15, depth: 21, height: 9, roofRise: 15, doorWidth: 3, wall: CHURCH_STONE, roof: TILE_ROOF, tower: true, tallWindows: true, windowBlock: STAINED_GLASS, noChimney: true },
  // Open-air lots with no walls, built from the pieces in flatBlock below.
  plaza: { name: 'plaza', width: 22, depth: 22, height: 0, wall: PLAZA, roof: PLAZA, flat: true, extraHeight: 5, doorWidth: 0 },
  fuel: { name: 'fuel', width: 20, depth: 16, height: 0, wall: CONCRETE, roof: RUST_ROOF, flat: true, extraHeight: 6, doorWidth: 0 },
  market: { name: 'market', width: 22, depth: 14, height: 0, wall: PLAZA, roof: AWNING, flat: true, extraHeight: 5, doorWidth: 0 },
}

const mod = (n, m) => ((n % m) + m) % m

// Large coherent neighborhoods make residential and industrial areas readable
// as districts. The center is residential, with civic and industrial blocks to
// the east and additional seeded districts beyond them.
export function districtAt(cellX, cellZ) {
  const dx = Math.floor(cellX / districtSize)
  const dz = Math.floor(cellZ / districtSize)
  if ((dx === -1 || dx === 0) && (dz === -1 || dz === 0)) return 'residential'
  if (dx === 1 && dz === 0) return 'civic'
  if ((dx === 1 && (dz === -1 || dz === 1)) || (dx === 2 && dz >= -1 && dz <= 1)) return 'industrial'
  const roll = hash2(dx, dz, config.terrain.seed + config.districts.seedOffset)
  return roll < 0.5 ? 'residential' : roll < 0.73 ? 'industrial' : roll < 0.9 ? 'civic' : 'mixed'
}

function typeForLot(cellX, cellZ, district) {
  const localX = mod(cellX, districtSize)
  const localZ = mod(cellZ, districtSize)
  if (district === 'civic' && localX === 2 && localZ === 2) return TYPES.hospital
  if (district === 'civic' && localX === 4 && localZ === 1) return TYPES.school
  if (district === 'civic' && localX === 4 && localZ === 2) return TYPES.schoolField
  // Roads run every fourth lot, so only the lots in the middle of a road block (2 mod 4 in both
  // directions) have room for a church or a square; there, residential areas get one now and then.
  if (district === 'residential' && mod(cellX, 4) === 2 && mod(cellZ, 4) === 2) {
    const pick = hash2(cellX, cellZ, config.terrain.seed + 5310)
    if (pick < 0.45) return TYPES.church
    if (pick < 0.7) return TYPES.plaza
  }
  const roll = hash2(cellX * 17 + cellZ * 37, cellZ * 31 - cellX * 11, config.terrain.seed + 5300)
  // Distance from the city centre (the world origin, a lot corner), in lots. The middle is a dense
  // downtown with towers, and the next ring is mixed low-rise, whatever district tile it is in.
  const centre = Math.max(Math.abs(cellX + 0.5), Math.abs(cellZ + 0.5))
  if (district !== 'civic' && centre < 3.5) {
    return roll < 0.22 ? TYPES.skyscraper : roll < 0.5 ? TYPES.office : roll < 0.72 ? TYPES.apartment : roll < 0.84 ? TYPES.shop : roll < 0.93 ? TYPES.market : TYPES.plaza
  }
  if (district === 'residential' && centre < 6) {
    return roll < 0.2 ? TYPES.house : roll < 0.42 ? TYPES.rowhouse : roll < 0.74 ? TYPES.apartment : roll < 0.86 ? TYPES.shop : roll < 0.93 ? TYPES.plaza : TYPES.market
  }
  if (district === 'residential') return roll < 0.44 ? TYPES.house : roll < 0.72 ? TYPES.rowhouse : roll < 0.84 ? TYPES.apartment : roll < 0.90 ? TYPES.plaza : roll < 0.97 ? TYPES.shop : TYPES.market
  if (district === 'industrial') return roll < 0.46 ? TYPES.warehouse : roll < 0.82 ? TYPES.factory : roll < 0.9 ? TYPES.office : roll < 0.96 ? TYPES.fuel : TYPES.warehouse
  if (district === 'civic') return roll < 0.35 ? TYPES.apartment : roll < 0.7 ? TYPES.office : roll < 0.85 ? TYPES.market : TYPES.plaza
  if (roll < 0.18) return TYPES.skyscraper
  if (roll < 0.37) return TYPES.office
  if (roll < 0.54) return TYPES.apartment
  const local = hash2(cellX * 19 - cellZ * 23, cellZ * 13 + cellX * 7, config.terrain.seed + 5301)
  return local < 0.25 ? TYPES.shop : local < 0.45 ? TYPES.market : local < 0.6 ? TYPES.fuel : local < 0.8 ? TYPES.warehouse : TYPES.rowhouse
}

function intersectsTestArea(x, z, radius) {
  const a = config.testArea
  return x + radius >= a.x0 - 5 && x - radius <= a.x1 + 5 && z + radius >= a.z0 - 5 && z - radius <= a.z1 + 5
}

export function buildingPlansForCell(cellX, cellZ) {
  const district = districtAt(cellX, cellZ)
  if (hash2(cellX, cellZ, config.terrain.seed + 1303) >= 0.99) return []
  const type = typeForLot(cellX, cellZ, district)
  const candidates = []
  for (const [lx, lz] of [[11, 11], [13, 13], [12, 12], [11, 13], [13, 11]]) {
    const x = cellX * BUILDING_CELL + lx + Math.floor(hash2(cellX * 7 + lx, cellZ * 11 + lz, config.terrain.seed + 1301) * 3) - 1
    const z = cellZ * BUILDING_CELL + lz + Math.floor(hash2(cellX * 13 + lx, cellZ * 5 + lz, config.terrain.seed + 1302) * 3) - 1
    if (!intersectsTestArea(x, z, Math.max(type.width, type.depth) / 2 + 2)) candidates.push({ ...type, id: `building:${cellX},${cellZ}`, cellX, cellZ, district, x, z })
  }
  if (!candidates.length) return []
  const offset = Math.floor(hash2(cellX, cellZ, config.terrain.seed + 1305) * candidates.length)
  return [...candidates.slice(offset), ...candidates.slice(0, offset)]
}

// Concrete steps in front of the door, one block lower for each block further out, up to
// PORCH_DEPTH blocks. They only fill air above the natural ground (`ground`), so a building on
// a slope can still be entered from a street that is a few blocks below its floor.
export const PORCH_DEPTH = 4
export function porchBlock(site, x, y, z, ground) {
  if (site.flat) return null
  const lx = x - (site.x - Math.floor(site.width / 2))
  const k = z - (site.z - Math.floor(site.depth / 2)) - (site.depth - 1)
  if (k < 1 || k > PORCH_DEPTH) return null
  const doorStart = Math.floor((site.width - site.doorWidth) / 2)
  if (lx < doorStart - 1 || lx > doorStart + site.doorWidth) return null
  return y >= ground && y < site.baseY - k ? CONCRETE : null
}

// Open-air lots (plaza, fuel station, market): no walls, so a pure function of the position in
// the lot. relY 0 is the walking level and relY -1 the paving. Returns null outside the lot.
function flatBlock(site, lx, lz, relY) {
  if (lx < 0 || lx >= site.width || lz < 0 || lz >= site.depth) return null
  if (relY === -1) return site.wall
  if (relY < 0 || relY > site.extraHeight) return null
  return FLAT[site.name](site, lx, lz, relY) ?? AIR
}

const FLAT = {
  // Stone dais with a pillar and lamp, four corner lamps and a few benches.
  plaza(site, lx, lz, y) {
    const mid = Math.floor(site.width / 2)
    const c = Math.max(Math.abs(lx - mid), Math.abs(lz - 6))
    if (y === 0 && c <= 3) return CHURCH_STONE
    if (y === 1 && c <= 1) return CHURCH_STONE
    if ((y === 2 || y === 3) && c === 0) return CHURCH_STONE
    if (y === 4 && c === 0) return LAMP_HEAD
    for (const [px, pz] of [[2, 2], [site.width - 3, 2], [2, site.depth - 3], [site.width - 3, site.depth - 3]]) {
      if (lx === px && lz === pz) return y < 4 ? LAMP_POST : y === 4 ? LAMP_HEAD : AIR
    }
    const bench = (lx >= 4 && lx <= 6) || (lx >= site.width - 7 && lx <= site.width - 5)
    if (y === 0 && bench && (lz === 4 || lz === site.depth - 5)) return PLANKS
    // A tree in each back corner of the square.
    for (const px of [5, site.width - 6]) {
      if (lx === px && lz === 11 && y < 4) return LOG
      if (Math.abs(lx - px) <= 1 && Math.abs(lz - 11) <= 1 && (y === 3 || y === 4)) return LEAVES
    }
    return AIR
  },
  // A kiosk with a shop window, a canopy on four pillars over two pumps, and a price pylon.
  fuel(site, lx, lz, y) {
    if (lx >= 1 && lx <= 8 && lz >= 1 && lz <= 6 && y <= 3) {
      if (y === 3) return site.roof
      const edge = lx === 1 || lx === 8 || lz === 1 || lz === 6
      if (!edge) return lz === 2 && y === 0 && lx >= 2 && lx <= 7 ? SHELF : AIR
      if (lz === 6 && lx >= 4 && lx <= 5 && y <= 1) return AIR
      return y === 1 && lz === 6 ? GLASS : y === 1 && (lx === 1 || lx === 8) && lz >= 3 && lz <= 4 ? GLASS : STUCCO
    }
    const pillar = (lx === 4 || lx === 15) && (lz === 8 || lz === 13)
    if (pillar && y <= 3) return METAL
    if (y === 4 && lx >= 4 && lx <= 15 && lz >= 8 && lz <= 13) return site.roof
    if ((lx === 7 || lx === 12) && (lz === 10 || lz === 11) && y <= 1) return METAL
    if (lx === 18 && lz === 12 && y <= 3) return METAL
    if (y >= 4 && y <= 5 && lx >= 17 && lx <= 19 && lz === 12) return FUEL_SIGN
    return AIR
  },
  // Six stalls in two rows: timber posts, a striped awning, a counter and goods under it.
  market(site, lx, lz, y) {
    for (const row of [1, 9]) for (const col of [2, 9, 16]) {
      const u = lx - col, v = lz - row
      if (u < 0 || u > 4 || v < 0 || v > 2) continue
      const post = (u === 0 || u === 4) && (v === 0 || v === 2)
      if (post && y <= 2) return PLANKS
      if (y === 3) return AWNING
      if (y === 0 && v === 1 && u >= 1 && u <= 3) return u === 2 ? CRATE : PLANKS
      return AIR
    }
    if (lx === 11 && lz === 12 && y <= 2) return PLANKS
    if (lx === 11 && lz === 12 && y === 3) return MARKET_SIGN
    return AIR
  },
}

// Gable roof of Minecraft-style stairs. Each slope climbs one block per block towards the ridge
// (45 degrees), so it is width / 2 stair rows high. Row 0 sits on the wall tops. The roof reaches
// one block past the walls on every side: an eave over each long wall (row -1) and a rake over
// each gable end. An odd width gets a full block along the ridge. The gable walls are built
// behind the stairs, so the roof line stays a clean half-step slope.
// Returns undefined where the roof has nothing to say and the normal building code applies.
function gableRoofBlock(site, lx, lz, relY) {
  const width = site.width
  const half = Math.floor(width / 2)
  const row = relY - site.height
  if (lz < -1 || lz > site.depth || lx < -1 || lx > width) return undefined
  if (site.tower && row >= 0) {
    const t = towerBlock(site, lx, lz, row)
    if (t !== undefined) return t
  }
  const k = Math.min(lx, width - 1 - lx) // steps in from the eave; -1 on the overhang
  const ridge = width % 2 === 1 && lx === half
  const surface = ridge ? half - 1 : k // the row where this column's roof sits
  const stair = lx < half ? ROOF_STAIR_UP : ROOF_STAIR_DOWN
  if (row < 0) return row === -1 && k === -1 ? stair : undefined
  if (!site.noChimney && !ridge && row >= k && row <= half + 1 && inChimney(site, lx, lz, k, row)) return BRICK
  if (row === surface) return ridge ? site.roof ?? TILE_ROOF : stair
  if (row > surface) return null
  // Below the roof only the gable walls (the front and back rows) fill the triangle.
  if (lz !== 0 && lz !== site.depth - 1) return null
  // A small attic window in the middle of each gable, in the same weathered state as the others.
  if ((row === 1 || row === 2) && Math.abs(2 * lx - (width - 1)) <= 1) {
    const roll = (lx * 11 + row * 7 + site.cellX + site.cellZ) % 17
    return roll === 0 ? AIR : roll < 3 ? BOARDS : site.windowBlock ?? GLASS
  }
  return site.wall
}

// A steeple: a hollow 3 x 3 stone tower flush with the front wall, standing on the roof, with an
// open belfry, a hip cap and a spire. Returns undefined outside the tower.
function towerBlock(site, lx, lz, row) {
  const half = Math.floor(site.width / 2)
  if (lx < half - 1 || lx > half + 1 || lz < site.depth - 3) return undefined
  const top = half + 3
  const centre = lx === half && lz === site.depth - 2
  if (row <= top) {
    if (centre) return AIR
    const facing = (lx === half && (lz === site.depth - 1 || lz === site.depth - 3)) || (lz === site.depth - 2 && lx !== half)
    return facing && row >= top - 2 ? AIR : CHURCH_STONE
  }
  if (row === top + 1) return TILE_ROOF
  return centre && row <= top + 4 ? TILE_ROOF : null
}

// A 2 x 2 brick chimney on one slope, standing from the roof surface to two blocks above the
// ridge. Which slope, and how far along the roof, is picked from the lot.
function inChimney(site, lx, lz, k, row) {
  const half = Math.floor(site.width / 2)
  const x0 = hash2(site.cellX, site.cellZ, config.terrain.seed + 2400) < 0.5 ? half - 3 : site.width - half + 1
  if (lx < x0 || lx > x0 + 1) return false
  const z0 = 3 + Math.floor(hash2(site.cellZ, site.cellX, config.terrain.seed + 2401) * (site.depth - 8))
  return lz >= z0 && lz <= z0 + 1
}

export function buildingBlockAt(site, x, y, z, ground = site.baseY) {
  const minX = site.x - Math.floor(site.width / 2)
  const minZ = site.z - Math.floor(site.depth / 2)
  const lx = x - minX
  const lz = z - minZ
  const frontZ = minZ + site.depth - 1
  const centerX = site.x
  const relY = y - site.baseY
  if (site.name === 'schoolField') {
    if (lx < 0 || lx >= site.width || lz < 0 || lz >= site.depth) return null
    if (y === site.baseY) return AIR
    if (y !== site.baseY - 1) return null
    const midX = Math.floor(site.width / 2)
    const midZ = Math.floor(site.depth / 2)
    const dx = lx - midX
    const dz = lz - midZ
    const penaltyBox = (lx <= 4 || lx >= site.width - 5) && Math.abs(dz) <= 3 && (lx === 4 || lx === site.width - 5 || Math.abs(dz) === 3)
    const centerCircle = Math.abs(dx * dx + dz * dz - 25) <= 5
    const line = lx === 0 || lx === site.width - 1 || lz === 0 || lz === site.depth - 1 || lx === midX || lz === midZ || penaltyBox || centerCircle
    return line ? SCHOOL_FIELD_LINE : GRASS
  }
  if (site.flat) return flatBlock(site, lx, lz, relY)
  if (site.roofRise && relY >= site.height - 1 && relY < site.height + site.roofRise) {
    const roof = gableRoofBlock(site, lx, lz, relY)
    if (roof !== undefined) return roof
  }
  // A raised central roof section makes the school easy to spot above nearby blocks.
  if (site.name === 'school' && relY > site.height && relY <= site.height + 3) {
    const tx = x - centerX
    const tz = z - (site.z - 2)
    if (Math.abs(tx) <= 2 && Math.abs(tz) <= 2) {
      if (relY === site.height + 3) return TILE_ROOF
      if (Math.abs(tx) === 2 || Math.abs(tz) === 2) {
        if (relY === site.height + 2 && tz === 2 && tx === 0) return SCHOOL_SIGN
        return SCHOOL_BRICK
      }
    }
  }
  const inFront = z > frontZ && z <= frontZ + 3
  // Covered ambulance arrival for the hospital and a sheltered main entrance at school.
  if ((site.name === 'hospital' || site.name === 'school') && inFront && Math.abs(x - centerX) <= (site.name === 'hospital' ? 5 : 4)) {
    const canopyY = site.baseY + (site.name === 'hospital' ? 6 : 5)
    if (y === canopyY) return site.name === 'hospital' ? HOSPITAL_PANEL : SCHOOL_BRICK
    if (x === centerX - (site.name === 'hospital' ? 4 : 3) || x === centerX + (site.name === 'hospital' ? 4 : 3)) {
      if (y >= site.baseY && y < canopyY && z === frontZ + 2) return CONCRETE
    }
  }
  if (lx < 0 || lx >= site.width || lz < 0 || lz >= site.depth) {
    // A compact loading apron keeps factory doors clear for trucks and gives the yard a hard edge.
    if ((site.name === 'factory' || site.name === 'warehouse') && ground > config.terrain.waterLevel + 1 && z > frontZ && z <= frontZ + 3 && Math.abs(x - centerX) <= 7 && y === ground - 1) return CONCRETE
    // Shops get a striped awning over the whole shopfront, above head height so the door stays clear.
    if (site.name === 'shop' && lz === site.depth && lx >= 0 && lx < site.width && relY === 3) return AWNING
    // Apartments get a balcony ledge in front of every window bay, level with each floor slab.
    if (site.name === 'apartment' && lz === site.depth && lx >= 0 && lx < site.width && relY >= 3 && relY < site.height && relY % 4 === 3 && lx % 5 >= 1 && lx % 5 <= 3 && Math.floor(lx / 5) % 2 === 0) return CONCRETE
    return null
  }
  if (relY === -1) return FLOOR
  // Four marker lamps stand on the helipad.
  if (site.name === 'hospital' && relY === site.height + 1) {
    const dx = lx - Math.floor(site.width / 2), dz = lz - Math.floor(site.depth / 2)
    return Math.abs(dx) === 4 && Math.abs(dz) === 4 ? LAMP_HEAD : null
  }
  if (relY < 0 || relY > site.height) return null

  const edgeX = lx === 0 || lx === site.width - 1
  const edgeZ = lz === 0 || lz === site.depth - 1
  const edge = edgeX || edgeZ
  if (relY === site.height) {
    if (site.name === 'hospital') {
      const dx = lx - Math.floor(site.width / 2), dz = lz - Math.floor(site.depth / 2)
      if (dx * dx + dz * dz <= 20) {
        const h = (Math.abs(dx) === 2 && Math.abs(dz) <= 2) || (dz === 0 && Math.abs(dx) <= 2)
        return h ? SCHOOL_FIELD_LINE : PLAZA
      }
    }
    if ((lx * 7 + lz * 13 + site.cellX * 3 + site.cellZ) % 29 === 0) return AIR
    return site.roof ?? ROOF
  }
  if (!edge) return interiorBlock(site, lx, lz, relY)

  const front = lz === site.depth - 1
  const doorStart = Math.floor((site.width - site.doorWidth) / 2)
  if (front && lx >= doorStart && lx < doorStart + site.doorWidth && relY < 3) return AIR
  if (front && (site.name === 'factory' || site.name === 'warehouse') && relY >= 1 && relY <= 4 && (lx >= 2 && lx <= 5 || lx >= site.width - 6 && lx <= site.width - 3)) return LOADING_DOOR
  if (front && relY === 3 && lx === Math.floor(site.width / 2) && site.sign) return site.sign
  if (front && relY === 3 && lx === Math.floor(site.width / 2)) return SIGN

  const along = edgeX ? lz : lx
  const bay = along % 5
  const floorWindow = site.tallWindows ? relY >= 1 && relY <= 5 : relY % 4 === 1 || relY % 4 === 2
  const lowerWindow = !site.tallWindows && site.height <= 9 && (relY === 1 || relY === 2)
  if ((floorWindow || lowerWindow) && bay >= 1 && bay <= 3) {
    const roll = (along * 11 + relY * 7 + site.cellX + site.cellZ) % 17
    if (roll === 0) return AIR
    if (roll < 3 && !site.tallWindows) return BOARDS
    return site.windowBlock ?? GLASS
  }
  // Weathering: collapsed patches of wall (3 wide, 2 high, which also let you in without the
  // door) and spray-painted tags near the ground.
  const wallId = edgeX ? (lx === 0 ? 1 : 2) : (lz === 0 ? 3 : 4)
  const patchX = site.cellX * 97 + Math.floor(along / 3) + wallId * 1000
  const patchY = site.cellZ * 89 + Math.floor(relY / 2)
  if (hash2(patchX, patchY, config.terrain.seed + 2300) < 0.035) return AIR
  if (relY <= 2 && hash2(patchX, patchY, config.terrain.seed + 2301) < 0.05) return GRAFFITI
  return site.wall
}
