import { CanvasTexture, Frustum, Matrix4, NearestFilter, SRGBColorSpace, Sphere, Vector3 } from 'three'
import config from '../configs/zombies.json'
import worldConfig from '../configs/world.json'
import { createCharacter } from './character.js'
import { hash2 } from './noise.js'
import { roadAt, surfaceHeight } from './terrain.js'
import { canStepUp, moveAndCollide } from './physics.js'
import { WATER } from './blocks.js'
import { sound } from './audio.js'

const TYPES = Object.fromEntries(config.types.map((type) => [type.id, type]))
const TOTAL_WEIGHT = config.types.reduce((sum, type) => sum + type.weight, 0)
const SEED = worldConfig.terrain.seed + config.seedOffset
const TAU = Math.PI * 2
const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
const lerp = (a, b, t) => a + (b - a) * t

// ---------------------------------------------------------------------------------------------
// Skins. Every type paints its own 64x32 skin (classic layout, see character.js) from a few colours,
// with torn cloth, blood and a face, so the zombies need no image files. A second, red copy is shown
// for a moment when a zombie is hit.
// ---------------------------------------------------------------------------------------------
function paintSkin(type) {
  const { skin, shirt, pants, accent, eyes, style } = type.skin
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 32
  const g = canvas.getContext('2d')
  let state = [...type.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
  const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296 }
  const shade = (hex, amount = 0.12) => {
    const n = parseInt(hex.slice(1), 16)
    const k = 1 - amount + rand() * amount * 2
    const c = (shift) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * k)))
    return `rgb(${c(16)},${c(8)},${c(0)})`
  }
  const fill = (x, y, w, h, hex, amount) => {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { g.fillStyle = shade(hex, amount); g.fillRect(x + i, y + j, 1, 1) }
  }
  const speckle = (x, y, w, h, hex, chance) => {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (rand() < chance) { g.fillStyle = hex; g.fillRect(x + i, y + j, 1, 1) }
  }

  // Head (0,0)-(32,16): skin all over, dark hair on top, back and the sides' upper rows.
  fill(0, 0, 32, 16, skin, 0.1)
  fill(8, 0, 8, 8, '#2a2118', 0.3) // top
  fill(24, 8, 8, 8, '#2a2118', 0.3) // back
  fill(0, 8, 8, 3, '#2a2118', 0.3) // sides
  fill(16, 8, 8, 3, '#2a2118', 0.3)
  fill(8, 8, 8, 2, '#2a2118', 0.3) // fringe
  if (style === 'hoodie') { fill(8, 8, 8, 2, shirt, 0.1); fill(0, 8, 8, 4, shirt, 0.1); fill(16, 8, 8, 4, shirt, 0.1); fill(24, 8, 8, 8, shirt, 0.1); fill(8, 0, 8, 8, shirt, 0.1) }
  if (style === 'brute') { fill(8, 0, 8, 8, skin, 0.1); fill(24, 8, 8, 8, skin, 0.1); fill(0, 8, 8, 8, skin, 0.1); fill(16, 8, 8, 8, skin, 0.1); fill(8, 8, 8, 8, skin, 0.1) } // bald
  // Face: glowing eyes, a dark mouth with teeth, a wound.
  g.fillStyle = '#1a1010'; g.fillRect(9, 10, 2, 2); g.fillRect(13, 10, 2, 2)
  g.fillStyle = eyes; g.fillRect(9, 11, 2, 1); g.fillRect(13, 11, 2, 1)
  g.fillStyle = '#2a0808'; g.fillRect(10, 13, 4, 2)
  g.fillStyle = '#d8d4c0'; g.fillRect(10, 13, 1, 1); g.fillRect(12, 13, 1, 1); g.fillRect(13, 14, 1, 1)
  speckle(8, 8, 8, 8, accent, 0.07)
  g.fillStyle = accent; g.fillRect(14, 8 + Math.floor(rand() * 3), 2, 3) // gash

  // Torso (16,16)-(40,32): the shirt, with torn patches of skin and dried blood.
  fill(16, 16, 24, 16, style === 'brute' ? skin : shirt, 0.1)
  if (style === 'brute') { fill(16, 24, 24, 8, pants, 0.1); fill(20, 20, 8, 3, '#2a2a2a', 0.1) } // bare chest, belt
  const patches = style === 'torn' ? 9 : 5
  for (let i = 0; i < patches; i++) { const x = 20 + Math.floor(rand() * 6), y = 20 + Math.floor(rand() * 9); fill(x, y, 1 + Math.floor(rand() * 3), 1 + Math.floor(rand() * 3), skin, 0.1) }
  speckle(16, 16, 24, 16, accent, 0.11)
  fill(20, 28, 8, 2, accent, 0.25) // hem soaked in blood

  // Arms (40,16)-(56,32): sleeves down to the elbow, bare forearms and hands below.
  fill(40, 16, 16, 16, skin, 0.1)
  const sleeve = style === 'hoodie' ? 9 : style === 'brute' ? 0 : 5
  if (sleeve) for (const x of [40, 44, 48, 52]) fill(x, x === 44 || x === 52 ? 20 : 20, 4, sleeve, shirt, 0.1)
  fill(44, 16, 4, 4, sleeve ? shirt : skin, 0.1)
  speckle(40, 16, 16, 16, accent, 0.16)

  // Legs (0,16)-(16,32): trousers, torn open at the knees, dark shoes.
  fill(0, 16, 16, 16, pants, 0.1)
  for (let i = 0; i < 5; i++) fill(Math.floor(rand() * 14), 24 + Math.floor(rand() * 5), 1 + Math.floor(rand() * 2), 1 + Math.floor(rand() * 3), skin, 0.1)
  for (const x of [0, 4, 8, 12]) fill(x, 30, 4, 2, '#1b1b1d', 0.1)
  speckle(0, 16, 16, 16, accent, 0.09)

  const texture = new CanvasTexture(canvas)
  texture.magFilter = NearestFilter
  texture.minFilter = NearestFilter
  texture.generateMipmaps = false
  texture.colorSpace = SRGBColorSpace

  const hurtCanvas = document.createElement('canvas')
  hurtCanvas.width = 64
  hurtCanvas.height = 32
  const h = hurtCanvas.getContext('2d')
  h.drawImage(canvas, 0, 0)
  h.globalCompositeOperation = 'source-atop'
  h.fillStyle = 'rgba(255, 30, 30, 0.6)'
  h.fillRect(0, 0, 64, 32)
  const hurt = new CanvasTexture(hurtCanvas)
  hurt.magFilter = NearestFilter
  hurt.minFilter = NearestFilter
  hurt.generateMipmaps = false
  hurt.colorSpace = SRGBColorSpace
  return { texture, hurt }
}

const firstMesh = (root) => { let found = null; root.traverse((o) => { if (!found && o.isMesh) found = o }); return found }

// One set of skins and materials per type, made the first time a zombie of that type appears.
const assets = new Map()
function assetsFor(type) {
  if (!assets.has(type.id)) {
    const { texture, hurt } = paintSkin(type)
    assets.set(type.id, {
      skin: texture,
      normal: firstMesh(createCharacter(texture).root).material,
      hurt: firstMesh(createCharacter(hurt).root).material,
    })
  }
  return assets.get(type.id)
}

// ---------------------------------------------------------------------------------------------
// One zombie.
// ---------------------------------------------------------------------------------------------
class Zombie {
  constructor(type, cellKey, x, y, z) {
    this.type = type
    this.cellKey = cellKey
    this.position = new Vector3(x, y, z)
    this.velocity = new Vector3()
    this.onGround = false
    this.blocked = false
    this.hp = type.hp
    this.maxHp = type.hp
    this.state = 'idle'
    this.yaw = Math.random() * TAU
    this.wanderT = Math.random() * 2
    this.wanderYaw = this.yaw
    this.detourT = 0
    this.detourSide = 1
    this.windupT = 0
    this.cooldown = type.attackCooldown * Math.random()
    this.hitFlash = 0
    this.deadT = 0
    this.alerted = false
    this.groanT = 2 + Math.random() * 6
    this.phase = Math.random() * TAU
    this.walkBlend = 0
    this.attackBlend = 0
    this.lastX = x
    this.lastZ = z
    this.knock = new Vector3()
    this.stagger = 0 // seconds the zombie is stunned by a hit: it cannot walk or strike
    this.height = (type.crawl ? 0.8 : 1.8) * type.scale
    this.half = 0.38 * type.scale

    const asset = assetsFor(type)
    this.asset = asset
    const built = createCharacter(asset.skin)
    this.root = built.root
    this.parts = built.limbs
    this.upper = built.upper
    this.head = built.head
    this.root.rotation.order = 'YXZ'
    this.root.scale.setScalar(type.scale)
    this.meshes = []
    this.root.traverse((o) => { if (o.isMesh) this.meshes.push(o) })
    this.headTilt = (Math.random() - 0.5) * 0.5
  }

  get dead() { return this.state === 'dead' }

  setMaterial(material) { for (const mesh of this.meshes) mesh.material = material }
}

// ---------------------------------------------------------------------------------------------
// The population: spawns, steers and removes the zombies.
// ---------------------------------------------------------------------------------------------
export class Zombies {
  constructor({ scene, world, player, survival, effects }) {
    Object.assign(this, { scene, world, player, survival, effects })
    this.list = []
    this.active = new Map() // cell key -> zombie, so one cell never holds two
    this.killed = new Set() // cells whose zombie was killed stay empty
    this.timer = 0
    this.enabled = true
    this.kills = 0
    this.onKill = null // optional (zombie): called when one dies
    this.onPlayerHurt = null // optional (amount, zombie): the player was hit
    this.solid = (x, y, z) => world.isTerrainSolidAt(x, y, z)
    this.boxes = (a, b, c, d, e, f) => world.boxesNear(a, b, c, d, e, f)
    this.frustum = new Frustum()
    this.viewMatrix = new Matrix4()
    this.bounds = new Sphere()
    this.frame = 0
  }

  // Pick a type with the type weights, from a number in [0, 1).
  pickType(roll) {
    let target = roll * TOTAL_WEIGHT
    for (const type of config.types) { target -= type.weight; if (target < 0) return type }
    return config.types[0]
  }

  // Ground height at a column if a zombie can stand there (dry, open, not under a roof), else null.
  standingY(x, z) {
    const { world } = this
    const bx = Math.floor(x), bz = Math.floor(z)
    let g = surfaceHeight(bx, bz)
    if (world.terrain !== world.defaultTerrain) {
      // A dev test terrain is active: its ground is not the natural one, so look at the column itself.
      g = 79
      while (g > 0 && !world.isTerrainSolidAt(bx, g - 1, bz)) g--
    }
    if (!world.isTerrainSolidAt(bx, g - 1, bz)) return null
    for (let dy = 0; dy < 4; dy++) if (world.isTerrainSolidAt(bx, g + dy, bz)) return null // inside a building or a wall
    const below = world.terrain(bx, g - 1, bz), at = world.terrain(bx, g, bz)
    if (below === WATER || at === WATER) return null
    return g
  }

  spawn(typeId, x, z, cellKey = null) {
    const type = TYPES[typeId]
    if (!type) return null
    const y = this.standingY(x, z)
    if (y === null) return null
    const zombie = new Zombie(type, cellKey, x, y, z)
    this.list.push(zombie)
    if (cellKey) this.active.set(cellKey, zombie)
    this.scene.add(zombie.root)
    this.animate(zombie, 1 / 60) // put the model in place before the first frame
    zombie.root.visible = false // until the first update has checked the view
    return zombie
  }

  remove(zombie) {
    this.scene.remove(zombie.root)
    if (zombie.cellKey && this.active.get(zombie.cellKey) === zombie) this.active.delete(zombie.cellKey)
    this.list.splice(this.list.indexOf(zombie), 1)
  }

  clear() {
    for (const zombie of [...this.list]) this.remove(zombie)
  }

  // Tries to bring in one zombie on a ring around the player. Which cells hold a zombie, and of what
  // type, is decided by a hash of the cell, so the same places are infested on every run.
  trySpawn() {
    const { player } = this
    const [near, far] = config.spawnRing
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = Math.random() * TAU
      const radius = near + Math.random() * (far - near)
      const px = player.position.x + Math.cos(angle) * radius
      const pz = player.position.z + Math.sin(angle) * radius
      const cx = Math.floor(px / config.cellSize), cz = Math.floor(pz / config.cellSize)
      const key = `${cx},${cz}`
      if (this.active.has(key) || this.killed.has(key)) continue
      const x = (cx + 0.15 + hash2(cx, cz, SEED + 2) * 0.7) * config.cellSize
      const z = (cz + 0.15 + hash2(cx, cz, SEED + 3) * 0.7) * config.cellSize
      const distance = Math.hypot(x - player.position.x, z - player.position.z)
      if (distance < near || distance > far) continue
      const chance = config.density * (roadAt(Math.floor(x), Math.floor(z), 3) ? config.roadDensityBoost : 1)
      if (hash2(cx, cz, SEED) >= chance) continue
      const type = this.pickType(hash2(cx, cz, SEED + 1))
      if (this.spawn(type.id, x, z, key)) return true
    }
    return false
  }

  // Zombies within radius of a point notice the player (gunshots, fighting).
  alert(position, radius) {
    for (const zombie of this.list) {
      if (zombie.dead) continue
      if (Math.hypot(zombie.position.x - position.x, zombie.position.z - position.z) <= radius) zombie.alerted = true
    }
  }

  // First zombie a ray hits within maxDistance: { zombie, distance, head } or null. The zombie's box is
  // a thin pillar; a hit in its top fifth counts as a headshot.
  raycast(origin, direction, maxDistance) {
    let best = null
    for (const zombie of this.list) {
      if (zombie.dead) continue
      const { position, half, height } = zombie
      let tMin = 0, tMax = maxDistance
      const lo = [position.x - half, position.y, position.z - half]
      const hi = [position.x + half, position.y + height, position.z + half]
      const o = [origin.x, origin.y, origin.z], d = [direction.x, direction.y, direction.z]
      let hit = true
      for (let axis = 0; axis < 3 && hit; axis++) {
        if (Math.abs(d[axis]) < 1e-8) { if (o[axis] < lo[axis] || o[axis] > hi[axis]) hit = false; continue }
        let t1 = (lo[axis] - o[axis]) / d[axis], t2 = (hi[axis] - o[axis]) / d[axis]
        if (t1 > t2) [t1, t2] = [t2, t1]
        tMin = Math.max(tMin, t1)
        tMax = Math.min(tMax, t2)
        if (tMin > tMax) hit = false
      }
      if (!hit || (best && tMin >= best.distance)) continue
      const y = origin.y + direction.y * tMin
      best = { zombie, distance: tMin, head: y > position.y + height * 0.8 }
    }
    return best
  }

  // Applies damage. `from` is where it came from (for the knock back and to wake the zombie).
  damage(zombie, amount, from, knockback = 0) {
    if (zombie.dead) return false
    zombie.hp -= amount
    zombie.hitFlash = config.hitFlashTime
    zombie.alerted = true
    zombie.setMaterial(zombie.asset.hurt)
    const dx = zombie.position.x - from.x, dz = zombie.position.z - from.z
    const length = Math.hypot(dx, dz) || 1
    // The push adds to what the zombie already has (an SMG's rapid hits keep it back), up to a speed cap.
    // Heavy types resist it. A hit also staggers the zombie and, when strong, hops it off the ground.
    const push = knockback * config.knockbackScale * (1 - zombie.type.knockResist)
    zombie.knock.x += (dx / length) * push
    zombie.knock.z += (dz / length) * push
    const speed = Math.hypot(zombie.knock.x, zombie.knock.z)
    if (speed > config.maxKnockSpeed) { const k = config.maxKnockSpeed / speed; zombie.knock.x *= k; zombie.knock.z *= k }
    if (push > 0) {
      zombie.stagger = Math.min(config.maxStagger, Math.max(zombie.stagger, config.staggerBase + push * config.staggerPerPush))
      if (zombie.onGround && push > 4) zombie.velocity.y = Math.min(config.maxKnockHop, push * config.knockHop)
    }
    this.effects.blood.emit(zombie.position.x, zombie.position.y + zombie.height * 0.65, zombie.position.z, 7, { dirX: dx / length, dirZ: dz / length, speed: 2.2, spread: 2.5 })
    if (zombie.hp <= 0) { this.kill(zombie); return true }
    return false
  }

  kill(zombie) {
    zombie.state = 'dead'
    zombie.deadT = 0
    zombie.setMaterial(zombie.asset.normal)
    this.kills++
    if (zombie.cellKey) { this.killed.add(zombie.cellKey); this.active.delete(zombie.cellKey) }
    this.effects.blood.emit(zombie.position.x, zombie.position.y + zombie.height * 0.5, zombie.position.z, 14, { speed: 1.5, spread: 3.5 })
    if (this.onKill) this.onKill(zombie)
  }

  update(dt) {
    const { player, survival } = this
    this.frame++
    // Zombies outside the view (or far away) skip the pose update: nothing of them can be seen, and the
    // renderer already skips drawing them. Every one still thinks and moves, so they keep chasing.
    const camera = player.camera
    this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.viewMatrix)
    if (this.enabled && this.list.length < config.maxAlive && !survival.dead) {
      this.timer -= dt
      if (this.timer <= 0) { this.timer = config.spawnInterval; this.trySpawn() }
    }
    // Backwards, so removing the current zombie never skips one and no copy of the list is made.
    for (let i = this.list.length - 1; i >= 0; i--) {
      const zombie = this.list[i]
      const dx = player.position.x - zombie.position.x, dz = player.position.z - zombie.position.z
      const distance = Math.hypot(dx, dz)
      if (zombie.dead) {
        zombie.deadT += dt
        if (zombie.deadT > config.corpseTime + 0.6) { this.remove(zombie); continue }
      } else if (distance > config.despawnDistance) {
        this.remove(zombie) // left behind: its cell can fill again later
        continue
      } else {
        this.think(zombie, dt, dx, dz, distance)
        this.move(zombie, dt)
      }
      this.bounds.center.set(zombie.position.x, zombie.position.y + zombie.height * 0.5, zombie.position.z)
      this.bounds.radius = zombie.height
      const seen = this.frustum.intersectsSphere(this.bounds)
      zombie.root.visible = seen
      // Far zombies are small on screen: pose them every third frame, with the time that has passed.
      if (seen && (distance < 30 || (this.frame + i) % 3 === 0)) this.animate(zombie, distance < 30 ? dt : dt * 3)
      else if (!seen) { zombie.lastX = zombie.position.x; zombie.lastZ = zombie.position.z }
    }
    // Zombies push each other apart a little so a crowd does not collapse into one spot.
    for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) {
      const a = this.list[i], b = this.list[j]
      if (a.dead || b.dead) continue
      if (Math.abs(a.position.x - b.position.x) > 0.7 || Math.abs(a.position.z - b.position.z) > 0.7) continue
      const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z
      const d2 = dx * dx + dz * dz
      if (d2 > 0.5 || d2 === 0) continue
      const d = Math.sqrt(d2), push = (0.7 - d) * 0.5
      a.position.x -= (dx / d) * push * 0.5; a.position.z -= (dz / d) * push * 0.5
      b.position.x += (dx / d) * push * 0.5; b.position.z += (dz / d) * push * 0.5
    }
  }

  // Decides what to do: wander, chase the player, wind up and strike.
  think(zombie, dt, dx, dz, distance) {
    const { type } = zombie
    const { survival } = this
    zombie.cooldown -= dt
    if (zombie.hitFlash > 0) {
      zombie.hitFlash -= dt
      if (zombie.hitFlash <= 0) zombie.setMaterial(zombie.asset.normal)
    }
    // Stunned by a hit: stands still, and a strike it was winding up is cancelled.
    if (zombie.stagger > 0) {
      zombie.stagger -= dt
      if (zombie.state === 'windup') { zombie.state = 'chase'; zombie.cooldown = Math.max(zombie.cooldown, type.attackCooldown * 0.5) }
      zombie.speedNow = 0
      zombie.strike = 0
      return
    }
    const sees = !survival.dead && distance < type.aggroRange
    if (zombie.state === 'idle' && (sees || zombie.alerted)) {
      zombie.state = 'chase'
      sound.groan(1 / type.scale, Math.max(0.1, 1 - distance / 40))
    }
    if (zombie.state !== 'idle' && (survival.dead || distance > config.aggroLoseDistance)) { zombie.state = 'idle'; zombie.alerted = false }
    zombie.groanT -= dt
    if (zombie.state === 'chase' && zombie.groanT <= 0) {
      zombie.groanT = 4 + Math.random() * 6
      if (distance < 30) sound.groan((0.85 + Math.random() * 0.3) / type.scale, 1 - distance / 32)
    }

    const toward = Math.atan2(-dx, -dz) // the camera convention: forward = (-sin yaw, -cos yaw)
    zombie.speedNow = 0
    if (zombie.state === 'chase') {
      zombie.yaw = lerpAngle(zombie.yaw, toward, 1 - Math.exp(-8 * dt))
      const reach = type.attackRange
      const level = Math.abs(this.player.position.y - zombie.position.y) < 1.6
      if (distance <= reach && level && zombie.cooldown <= 0) {
        zombie.state = 'windup'
        zombie.windupT = type.windup
      } else if (distance > reach * 0.75) {
        zombie.speedNow = type.speed
      }
    } else if (zombie.state === 'windup') {
      zombie.yaw = lerpAngle(zombie.yaw, toward, 1 - Math.exp(-10 * dt))
      zombie.windupT -= dt
      if (zombie.windupT <= 0) {
        // The strike lands only if the player is still close enough.
        if (!survival.dead && distance <= type.attackRange * 1.3 && Math.abs(this.player.position.y - zombie.position.y) < 1.8) {
          survival.damage(type.damage)
          this.player.hurt(zombie.position.x, zombie.position.z, type.knockback)
          sound.hurt()
          if (this.onPlayerHurt) this.onPlayerHurt(type.damage, zombie)
        }
        zombie.cooldown = type.attackCooldown
        zombie.state = 'chase'
        zombie.strike = 0.3
      }
    } else {
      zombie.wanderT -= dt
      if (zombie.wanderT <= 0) {
        if (zombie.walkingAbout) { zombie.walkingAbout = false; zombie.wanderT = 1 + Math.random() * 3 } else {
          zombie.walkingAbout = Math.random() < 0.7
          zombie.wanderYaw = Math.random() * TAU
          zombie.wanderT = 2 + Math.random() * 3
        }
      }
      if (zombie.walkingAbout) { zombie.yaw = lerpAngle(zombie.yaw, zombie.wanderYaw, 1 - Math.exp(-3 * dt)); zombie.speedNow = type.speed * 0.3 }
    }
    if (zombie.strike > 0) zombie.strike -= dt
  }

  // Walks the zombie, with the same collision as the player. When something blocks it, it jumps a
  // one-block step, or sidesteps along the obstacle for a moment.
  move(zombie, dt) {
    const { velocity, type } = zombie
    let heading = zombie.yaw
    if (zombie.detourT > 0) { zombie.detourT -= dt; heading += zombie.detourSide * 1.1 }
    const speed = zombie.speedNow
    velocity.x = -Math.sin(heading) * speed + zombie.knock.x
    velocity.z = -Math.cos(heading) * speed + zombie.knock.z
    zombie.knock.multiplyScalar(Math.exp(-config.knockDecay * dt))
    if (zombie.onGround && zombie.blocked && speed > 0) {
      if (canStepUp(zombie, velocity.x, velocity.z, this.solid, this.boxes)) velocity.y = 8.5
      else if (zombie.detourT <= 0) { zombie.detourT = 0.6 + Math.random() * 0.5; zombie.detourSide = Math.random() < 0.5 ? -1 : 1 }
    }
    velocity.y = Math.max(velocity.y - 32 * dt, -40)
    moveAndCollide(zombie, Math.min(dt, 0.05), this.solid, this.boxes)
    if (zombie.position.y < -5) this.remove(zombie)
  }

  // Poses the model: shuffling legs, arms held out (raised over the head before a strike), a slouch.
  animate(zombie, dt) {
    const { type, parts, root, upper, head } = zombie
    const moved = Math.hypot(zombie.position.x - zombie.lastX, zombie.position.z - zombie.lastZ)
    zombie.lastX = zombie.position.x
    zombie.lastZ = zombie.position.z
    const walking = !zombie.dead && moved / Math.max(dt, 1e-4) > 0.25
    zombie.phase = (zombie.phase + (moved / (1.5 * type.scale)) * TAU) % (TAU * 100)
    zombie.walkBlend += ((walking ? 1 : 0) - zombie.walkBlend) * (1 - Math.exp(-10 * dt))
    const fast = type.speed > 3.5 ? 1 : 0
    const swing = (0.55 + 0.4 * fast) * zombie.walkBlend
    const step = Math.sin(zombie.phase)
    const t = performance.now() / 1000 + zombie.phase

    parts.rightLeg.rotation.x = step * swing
    parts.leftLeg.rotation.x = -step * swing
    const chasing = zombie.state === 'chase' || zombie.state === 'windup'
    let right, left
    if (type.crawl) {
      // Reaching forward alternately, dragging the legs.
      right = -1.9 + step * 0.5 * zombie.walkBlend
      left = -1.9 - step * 0.5 * zombie.walkBlend
      parts.rightLeg.rotation.x = 0.15 + step * 0.15 * zombie.walkBlend
      parts.leftLeg.rotation.x = 0.15 - step * 0.15 * zombie.walkBlend
    } else if (zombie.state === 'windup') {
      const w = 1 - zombie.windupT / type.windup
      right = lerp(-1.45, -2.7, smooth(w)); left = lerp(-1.45, -2.5, smooth(w)) // both arms up over the head
    } else if (zombie.strike > 0) {
      right = left = lerp(-0.7, -1.2, zombie.strike / 0.3) // slammed down
    } else if (chasing) {
      right = -1.45 + step * 0.12; left = -1.45 - step * 0.12 // the classic outstretched arms
    } else {
      right = -0.25 + Math.sin(t * 1.3) * 0.08 - step * 0.35 * zombie.walkBlend
      left = -0.45 + Math.sin(t * 1.1) * 0.08 + step * 0.35 * zombie.walkBlend // dangling, one a bit raised
    }
    parts.rightArm.rotation.x = right
    parts.leftArm.rotation.x = left
    parts.rightArm.rotation.z = -0.05
    parts.leftArm.rotation.z = 0.05

    const slouch = type.crawl ? 0 : type.id === 'brute' ? 0.3 : fast ? 0.32 : 0.2
    upper.rotation.x = slouch + (zombie.state === 'windup' ? -0.25 : 0)
    upper.rotation.y = step * 0.12 * zombie.walkBlend
    head.rotation.x = -slouch * 0.6 + (chasing ? 0 : 0.15)
    head.rotation.z = zombie.headTilt + Math.sin(t * 0.9) * 0.05

    root.position.set(zombie.position.x, zombie.position.y + Math.abs(Math.cos(zombie.phase)) * 0.03 * zombie.walkBlend, zombie.position.z)
    root.rotation.y = zombie.yaw + Math.PI
    if (type.crawl && !zombie.dead) root.rotation.x = 1.3
    if (zombie.dead) {
      // Falls over backwards, lies for a while, then sinks into the ground.
      const fall = smooth(zombie.deadT / 0.45)
      root.rotation.x = type.crawl ? lerp(1.3, 1.57, fall) : -fall * Math.PI / 2
      root.position.y += (type.crawl ? 0 : 0.12 * type.scale) * fall
      const sink = smooth((zombie.deadT - config.corpseTime) / 0.6)
      root.position.y -= sink * 0.4
      root.scale.setScalar(type.scale * (1 - sink * 0.6))
      parts.rightArm.rotation.x = lerp(parts.rightArm.rotation.x, -2.9, fall)
      parts.leftArm.rotation.x = lerp(parts.leftArm.rotation.x, -2.4, fall)
    }
  }
}

function lerpAngle(from, to, t) {
  let delta = (to - from) % TAU
  if (delta > Math.PI) delta -= TAU
  if (delta < -Math.PI) delta += TAU
  return from + delta * t
}

export { TYPES as ZOMBIE_TYPES }
