import { MathUtils } from 'three'
import config from '../configs/player.json'
import { canStepUp, moveAndCollide } from './physics.js'

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD']
const TRACKED_KEYS = new Set([...MOVE_KEYS, 'Space', config.interactKey])
const MAX_PITCH = MathUtils.degToRad(89)

// Terrain blocks are whole cells; props (cars, chests) are exact boxes. The two are checked apart so
// a car blocks exactly its own outline (see World.boxesNear).
const terrainSolid = (world) => (bx, by, bz) => world.isTerrainSolidAt(bx, by, bz)
const boxes = (world) => (a, b, c, d, e, f) => world.boxesNear(a, b, c, d, e, f)

// Click the canvas to capture the mouse (Esc releases it).
// Mouse looks around. WASD walks relative to where you face, Space jumps.
// Double-tap any of WASD to sprint: it lasts until you let go of all four keys.
// V switches between first and third person.
export class PlayerControls {
  constructor(player, domElement) {
    this.player = player
    this.keys = new Set()
    this.autoJump = config.autoJump // jump by itself when walking into a one-block step
    this.sprinting = false
    this.lastTap = new Map() // key code -> time of its last fresh press
    this.interactRequested = false
    this.lookScale = 1 // look speed multiplier, set from the pause menu (menu.js)
    this.invertY = false // looking up and down is reversed; a setting (settings.js)
    this.paused = false // set while a menu is open: movement and looking stop
    this.onInteract = null // optional (): called instead of world.interact when E is pressed

    // A tap on a phone must not ask for pointer lock (the browser warns on every tap); the touch controls
    // (touch.js, exposed as window.__touch) look and move without it.
    domElement.addEventListener('click', () => { if (!window.__touch?.enabled) domElement.requestPointerLock() })

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== domElement || this.paused) return
      player.yaw -= e.movementX * config.lookSensitivity * this.lookScale
      player.pitch = MathUtils.clamp(player.pitch - (this.invertY ? -1 : 1) * e.movementY * config.lookSensitivity * this.lookScale, -MAX_PITCH, MAX_PITCH)
    })

    window.addEventListener('keydown', (e) => {
      if (!e.repeat && e.code === config.toggleViewKey) player.toggleView()
      if (!TRACKED_KEYS.has(e.code)) return
      e.preventDefault()
      if (!e.repeat && e.code === config.interactKey) this.interactRequested = true
      if (!e.repeat && MOVE_KEYS.includes(e.code)) this.registerTap(e.code)
      this.keys.add(e.code)
    })
    window.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => {
      this.keys.clear()
      this.lastTap.clear()
    })
  }

  // A second fresh press of the same key soon after the first starts a sprint.
  registerTap(code) {
    const now = performance.now()
    const last = this.lastTap.get(code)
    if (last !== undefined && now - last <= config.doubleTapTime * 1000) {
      this.sprinting = true
      this.lastTap.delete(code) // a third quick tap must not count as a new double-tap
    } else {
      this.lastTap.set(code, now)
    }
  }

  update(dt, world) {
    const { player, keys } = this
    const { yaw, velocity } = player

    if (this.interactRequested) {
      if (this.onInteract) this.onInteract()
      else world.interact(player.camera)
      this.interactRequested = false
    }

    // While a menu is open the player stands still (gravity still applies) and ignores held keys.
    const held = this.paused ? new Set() : keys
    const x = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0)
    const z = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0)

    // Sprinting ends when every movement key is up (pressing A and D together still counts as held).
    if (!MOVE_KEYS.some((key) => held.has(key))) this.sprinting = false
    player.sprinting = this.sprinting // drives the field of view and the stride (see Player.animate)

    const half = config.width / 2
    const surfaceY = world.waterSurfaceAt(
      player.position.x - half, player.position.y, player.position.z - half,
      player.position.x + half, player.position.y + config.height, player.position.z + half,
    )
    const submersion = surfaceY === null ? 0 : surfaceY - player.position.y
    const inWater = submersion > 0 && (!player.onGround || submersion >= config.swim.floatDepth - 0.1)
    player.inWater = inWater

    // Horizontal speed is set directly (no sliding): forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
    velocity.x = 0
    velocity.z = 0
    if (x !== 0 || z !== 0) {
      const baseSpeed = inWater ? config.swim.speed : config.walkSpeed
      const sprintScale = this.sprinting ? (inWater ? config.swim.sprintMultiplier : config.sprintMultiplier) : 1
      const speed = (baseSpeed * sprintScale) / Math.hypot(x, z)
      velocity.x = (-Math.sin(yaw) * z + Math.cos(yaw) * x) * speed
      velocity.z = (-Math.cos(yaw) * z - Math.sin(yaw) * x) * speed
    }

    const walking = velocity.x !== 0 || velocity.z !== 0
    if (inWater) {
      const swim = config.swim
      const targetY = surfaceY - (held.has('Space') ? 0.55 : swim.floatDepth)
      const depth = targetY - player.position.y
      const shoreStepY = Math.max(player.position.y, Math.ceil(surfaceY) - 1)
      if (held.has('Space') && player.blocked && player.position.y >= surfaceY - swim.floatDepth - 0.25 && velocity.y < 1) {
        velocity.y = config.jumpSpeed
      } else if (
        this.autoJump && walking && player.blocked && velocity.y < 1 &&
        canStepUp({ position: { x: player.position.x, y: shoreStepY, z: player.position.z } }, velocity.x, velocity.z, terrainSolid(world), boxes(world))
      ) {
        velocity.y = config.jumpSpeed
      } else {
        if (depth > 0) {
          velocity.y += (config.gravity + depth * swim.buoyancy) * dt
          if (held.has('Space')) velocity.y = Math.max(velocity.y, Math.min(swim.upSpeed, depth * 12))
        }
        velocity.y = Math.max(velocity.y - config.gravity * dt, -config.terminalVelocity)
        if (depth > 0 || velocity.y <= 0) velocity.y *= Math.exp(-swim.verticalDrag * dt)
      }
    } else {
      if (held.has('Space') && player.onGround) {
        velocity.y = config.jumpSpeed
      } else if (
        this.autoJump && walking && player.onGround && player.blocked &&
        canStepUp(player, velocity.x, velocity.z, terrainSolid(world), boxes(world))
      ) {
        velocity.y = config.jumpSpeed
      }
      velocity.y = Math.max(velocity.y - config.gravity * dt, -config.terminalVelocity)
    }

    // Knock back from a zombie's hit (see Player.hurt) is added on top of the walking speed and fades out.
    velocity.x += player.knock.x
    velocity.z += player.knock.z
    player.knock.multiplyScalar(Math.exp(-config.knockDecay * dt))

    moveAndCollide(player, dt, terrainSolid(world), boxes(world))
  }
}
