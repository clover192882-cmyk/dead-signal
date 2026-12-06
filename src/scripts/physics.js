import config from '../configs/player.json'

const EPS = 1e-4
const MAX_STEP = 0.4 // never move more than this many blocks at once, so fast falls cannot skip through blocks
const KEYS = ['x', 'y', 'z']

// Moves the player by velocity * dt and stops it at solid blocks.
// The player is a box (width x height x width) with its feet at position.
// isSolid(bx, by, bz) answers for whole-number block coordinates.
// Sets player.onGround, and zeroes the velocity on any axis that hits something.
//
// boxesNear(minX, minY, minZ, maxX, maxY, maxZ) is optional. It returns the props (cars, chests)
// that overlap a region, as exact boxes { minX, maxX, minY, maxY, minZ, maxZ }, so the player is
// stopped by a car's real outline and not by every block cell the car touches.
export function moveAndCollide(player, dt, isSolid, boxesNear = null) {
  const { velocity } = player
  const fastest = Math.max(Math.abs(velocity.x), Math.abs(velocity.y), Math.abs(velocity.z))
  const steps = Math.max(1, Math.ceil((fastest * dt) / MAX_STEP))
  const stepTime = dt / steps

  player.onGround = false
  player.blocked = false
  for (let i = 0; i < steps; i++) {
    moveAxis(player, 0, velocity.x * stepTime, isSolid, boxesNear)
    moveAxis(player, 2, velocity.z * stepTime, isSolid, boxesNear)
    moveAxis(player, 1, velocity.y * stepTime, isSolid, boxesNear)
  }
}

// One axis at a time, so the player slides along walls instead of sticking to them.
function moveAxis(player, axis, delta, isSolid, boxesNear) {
  if (delta === 0) return
  const key = KEYS[axis]
  const { position } = player
  const half = config.width / 2
  position[key] += delta

  const low = [position.x - half, position.y, position.z - half].map(Math.floor)
  const high = [position.x + half, position.y + config.height, position.z + half].map((v) => Math.ceil(v) - 1)

  // The nearest solid block along the movement direction.
  let hit = null
  for (let x = low[0]; x <= high[0]; x++) {
    for (let y = low[1]; y <= high[1]; y++) {
      for (let z = low[2]; z <= high[2]; z++) {
        if (!isSolid(x, y, z)) continue
        const along = [x, y, z][axis]
        hit = hit === null ? along : delta > 0 ? Math.min(hit, along) : Math.max(hit, along)
      }
    }
  }
  const reach = axis === 1 ? config.height : half
  // Where the player would stand flush against the nearest block, with a tiny gap so it never overlaps.
  let stop = hit === null ? null : delta > 0 ? hit - reach - EPS : hit + 1 + (axis === 1 ? 0 : half) + EPS

  // Props are exact boxes. Any that the player now overlaps also give a stopping place; the nearest
  // of all of them (the one the player reached first) wins.
  if (boxesNear) {
    const lo = KEYS.map((k, i) => position[k] - (i === 1 ? 0 : half))
    const hi = KEYS.map((k, i) => position[k] + (i === 1 ? config.height : half))
    for (const box of boxesNear(lo[0], lo[1], lo[2], hi[0], hi[1], hi[2])) {
      const min = [box.minX, box.minY, box.minZ], max = [box.maxX, box.maxY, box.maxZ]
      const place = delta > 0 ? min[axis] - reach - EPS : max[axis] + (axis === 1 ? 0 : half) + EPS
      stop = stop === null ? place : delta > 0 ? Math.min(stop, place) : Math.max(stop, place)
    }
  }
  if (stop === null) return

  position[key] = stop
  player.velocity[key] = 0
  if (axis === 1 && delta < 0) player.onGround = true
  if (axis !== 1) player.blocked = true // ran into a wall
}

// Could the player get onto whatever is in front of them by jumping? True when the
// space one block higher, just ahead in the walking direction (dx, dz), is empty, so
// the thing in the way is a one-block step and not a taller wall.
export function canStepUp(player, dx, dz, isSolid, boxesNear = null) {
  const length = Math.hypot(dx, dz)
  if (length === 0) return false
  const half = config.width / 2
  const x = player.position.x + (dx / length) * 0.2
  const z = player.position.z + (dz / length) * 0.2
  const y = player.position.y + 1 + EPS * 2
  for (let bx = Math.floor(x - half); bx <= Math.ceil(x + half) - 1; bx++) {
    for (let by = Math.floor(y); by <= Math.ceil(y + config.height) - 1; by++) {
      for (let bz = Math.floor(z - half); bz <= Math.ceil(z + half) - 1; bz++) {
        if (isSolid(bx, by, bz)) return false
      }
    }
  }
  // A prop in the way that is taller than the step cannot be climbed either.
  if (boxesNear && boxesNear(x - half, y, z - half, x + half, y + config.height, z + half).length > 0) return false
  return true
}
