import config from '../configs/world.json'
import { AIR, CRATE, DUMPSTER, LAMP_HEAD, LAMP_POST, ROAD, ROAD_CRACKED, ROAD_LINE, RUBBLE } from './blocks.js'
import { hash2 } from './noise.js'

// Street-level dressing for the ruined city: worn road paint, cracks, debris, and the
// things you find on a pavement. Everything is a pure function of the seed and the
// world coordinates, like the rest of the generator.
//
// Seed streams used here (all added to terrain.seed): 2101 cracks, 2102-2104 lamp posts,
// 2105-2106 pavement clutter, 2107 road debris.
const seed = config.terrain.seed

const mod = (n, m) => ((n % m) + m) % m

// The block on top of a road column. centerX / centerZ are the middle lines of the road that runs
// along z and the one that runs along x through this column, and halfX / halfZ their half widths
// (an avenue is wider than a street).
export function roadSurface(x, z, centerX, centerZ, halfX, halfZ) {
  if (hash2(x, z, seed + 2101) < 0.07) return ROAD_CRACKED
  const alongZ = Math.abs(x - centerX) <= halfX
  const alongX = Math.abs(z - centerZ) <= halfZ
  // Short zebra stripes warn at the grid junctions, leaving the crossing itself open.
  const stripeZ = Math.ceil(halfZ + 1.5), stripeX = Math.ceil(halfX + 1.5)
  if (alongZ && (Math.abs(z - centerZ) === stripeZ || Math.abs(z - centerZ) === stripeZ + 1) && mod(x - centerX, 2) === 0) return ROAD_LINE
  if (alongX && (Math.abs(x - centerX) === stripeX || Math.abs(x - centerX) === stripeX + 1) && mod(z - centerZ, 2) === 0) return ROAD_LINE
  // Painted only where one road runs on its own (not at a crossing): a solid double line down an
  // avenue, and a dashed centre line on a street.
  if (alongZ && !alongX) {
    if (halfX > 3 ? Math.abs(x - centerX) === 1 : x === centerX && mod(z, 4) < 2) return ROAD_LINE
    // Lane edge dashes on an avenue.
    if (halfX > 3 && Math.abs(x - centerX) === 3 && mod(z, 6) < 3) return ROAD_LINE
  }
  if (alongX && !alongZ) {
    if (halfZ > 3 ? Math.abs(z - centerZ) === 1 : z === centerZ && mod(x, 4) < 2) return ROAD_LINE
    if (halfZ > 3 && Math.abs(z - centerZ) === 3 && mod(x, 6) < 3) return ROAD_LINE
  }
  return ROAD
}

// Rubble lying on the road, kept to the outer lanes so it does not land inside a parked car.
export function roadDebris(x, z, centerX, centerZ, halfX, halfZ) {
  const alongZ = Math.abs(x - centerX) <= halfX
  const alongX = Math.abs(z - centerZ) <= halfZ
  if (alongZ === alongX) return AIR // a crossing, or neither
  const fromCentre = alongZ ? Math.abs(x - centerX) : Math.abs(z - centerZ)
  if (fromCentre < 2) return AIR
  return hash2(x, z, seed + 2107) < 0.03 ? RUBBLE : AIR
}

// Props on the pavement beside a road. `outer` is the far edge of the pavement (lamp posts
// stand there), otherwise it is the strip next to the road (bins and crates). `h` is the
// height above the pavement surface.
export function streetProp(x, z, h, outer) {
  if (outer) {
    // A lamp every ten blocks along the road, with some missing, some snapped short and
    // some heads smashed off.
    if (mod(x + z, 10) !== 0 || hash2(x, z, seed + 2102) > 0.7) return AIR
    const height = 2 + Math.floor(hash2(x, z, seed + 2103) * 3)
    if (h < height) return LAMP_POST
    if (h === height && hash2(x, z, seed + 2104) < 0.6) return LAMP_HEAD
    return AIR
  }
  const roll = hash2(x, z, seed + 2105)
  if (h === 0) {
    if (roll < 0.015) return DUMPSTER
    if (roll < 0.03) return CRATE
    if (roll < 0.04) return RUBBLE
  }
  // Some crates are stacked two high.
  if (h === 1 && roll >= 0.015 && roll < 0.03 && hash2(x, z, seed + 2106) < 0.4) return CRATE
  return AIR
}
