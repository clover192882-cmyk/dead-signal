import { Vector3 } from 'three'
import { ITEMS } from './items.js'
import { createWeaponModel } from './weapons.js'
import { sound } from './audio.js'
import playerConfig from '../configs/player.json'
import combatConfig from '../configs/combat.json'

// What the player fights with when the selected slot holds no gun or melee weapon.
const FISTS = { id: 'fists', type: 'fist', ...combatConfig.fists }

const SHOT_STEP = 0.12 // how far a bullet advances per terrain check
const HEAD_BONUS = 2

// Weapon use: the held item (from the inventory) is shown in the character's hand, the left mouse
// button fires or swings it, R reloads. Guns have a magazine that is refilled from ammo in the bag.
// Bullets are traced as rays against the terrain and the zombies; melee hits whoever is in front.
export class Combat {
  constructor({ player, world, inventory, zombies, survival, effects, controls }) {
    Object.assign(this, { player, world, inventory, zombies, survival, effects, controls })
    this.mags = {} // gun id -> rounds in the magazine
    this.heldId = null
    this.cooldown = 0
    this.reloading = 0 // seconds left of a reload (0 = not reloading)
    this.reloadTime = 1
    this.triggerHeld = false
    this.triggerFresh = false // a new press, needed by semi-automatic guns
    this.pendingHit = null // { time, item } of a melee swing waiting for its strike moment
    this.punchSide = 1 // the fists alternate hands
    this.touch = false // true while touch controls are active: weapons then work without pointer lock
    this.dir = new Vector3()
    this.origin = new Vector3()
    this.muzzle = new Vector3()
    this.end = new Vector3()
    // Reused by every shot, so firing allocates nothing.
    this.shotDir = new Vector3()
    this.shotSide = new Vector3()
    this.shotUp = new Vector3()
    this.shotOrigin = new Vector3()
    this.shotBase = new Vector3()
    this.dealt = new Map()
    this.hitMarker = 0
    this.hitKind = 'hit' // 'hit', 'head' or 'kill': what the last hit was (the hit marker's colour)
    this.damageFlash = 0
    this.flashEnabled = true // the red edge flash when hurt; a setting (settings.js)
    this.onHitMarker = null // optional (headshot, killed)

    this.flashEl = document.createElement('div')
    Object.assign(this.flashEl.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', opacity: '0',
      background: 'radial-gradient(ellipse at center, transparent 45%, rgba(190,10,10,0.75) 100%)',
    })
    document.body.append(this.flashEl)
    this.markEl = document.createElement('div')
    this.markEl.textContent = '✕'
    Object.assign(this.markEl.style, {
      position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', pointerEvents: 'none',
      color: '#fff', fontSize: '22px', fontWeight: '700', textShadow: '0 0 4px #000', opacity: '0',
    })
    document.body.append(this.markEl)

    zombies.onPlayerHurt = () => { this.damageFlash = 1 }
    inventory.onChange(() => this.sync())
    // Keyboard and mouse call the same public methods (pressTrigger, releaseTrigger, reload) that the
    // touch buttons use, so there is one code path for every input device.
    window.addEventListener('mousedown', (e) => { if (e.button === 0) this.pressTrigger() })
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.releaseTrigger() })
    window.addEventListener('blur', () => this.releaseTrigger())
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyR' && !e.repeat && this.canAct()) this.reload()
    })
    this.sync()
  }

  // Weapons work only while the player is in control: the mouse is captured (the first click just captures
  // it) or touch controls are on (this.touch, set by the touch UI: there is no pointer lock on a phone),
  // no menu is open, and the player is alive.
  canAct() {
    return (this.touch || !!document.pointerLockElement) && !this.controls.paused && !this.survival.dead
  }

  // The fire / attack button went down. A new press starts one shot or swing; holding it keeps an
  // automatic gun firing.
  pressTrigger() {
    if (!this.canAct()) return
    if (this.held && this.held.type !== 'gun' && this.held.type !== 'melee') return // holding food, medicine or ammo: the button uses it (useItem.js), it does not punch
    this.triggerHeld = true
    this.triggerFresh = true
  }

  releaseTrigger() {
    this.triggerHeld = false
  }

  get held() { return this.inventory.heldItem }

  // The item used for attacks: the held gun or melee weapon, otherwise the fists.
  get weapon() {
    const item = this.held
    return item && (item.type === 'gun' || item.type === 'melee') ? item : FISTS
  }

  // Rounds in the held gun's magazine (a gun starts with a full one).
  get ammoInMag() {
    const item = this.held
    if (!item || item.type !== 'gun') return 0
    if (this.mags[item.id] === undefined) this.mags[item.id] = item.magazine
    return this.mags[item.id]
  }

  // Builds every weapon model once, mounted and visible, so the renderer compiles their material
  // before the first time one is drawn in a fight.
  prewarm(renderer, scene, camera) {
    this.effects.prewarm(renderer, scene, camera)
    const model = createWeaponModel('pistol')
    scene.add(model)
    renderer.compile(scene, camera)
    scene.remove(model)
  }

  // Shows the model of whatever is in the selected hotbar slot.
  sync() {
    const item = this.held
    const id = item && (item.type === 'gun' || item.type === 'melee') ? item.id : null
    if (id === this.heldId) return
    this.heldId = id
    this.reloading = 0
    this.pendingHit = null
    this.player.holdWeapon(id ? createWeaponModel(id) : null, item?.type)
  }

  reset() {
    this.mags = {}
    this.reloading = 0
    this.pendingHit = null
    this.triggerHeld = false
    this.cooldown = 0
    this.damageFlash = 0
    this.heldId = null
    this.sync()
  }

  reload() {
    const item = this.held
    if (!item || item.type !== 'gun' || this.reloading > 0) return
    if (this.ammoInMag >= item.magazine || this.inventory.count(item.ammo) <= 0) return
    this.reloadTime = item.reload ?? 1.5
    this.reloading = this.reloadTime
    this.player.aimTimer = 0
    sound.reload()
  }

  finishReload() {
    const item = this.held
    if (!item || item.type !== 'gun') return
    const need = item.magazine - this.ammoInMag
    const taken = this.takeAmmo(item.ammo, need)
    this.mags[item.id] = this.ammoInMag + taken
  }

  // Removes up to `count` of an ammo item from the bag. Returns how many were removed.
  takeAmmo(id, count) {
    let left = count
    for (let i = 0; i < this.inventory.slots.length && left > 0; i++) {
      const slot = this.inventory.slots[i]
      if (!slot || slot.id !== id) continue
      const used = Math.min(slot.count, left)
      slot.count -= used
      left -= used
      if (slot.count <= 0) this.inventory.slots[i] = null
    }
    this.inventory.changed()
    return count - left
  }

  // The direction the player looks, and the eye position.
  aim() {
    const { player } = this
    const cos = Math.cos(player.pitch)
    this.dir.set(-Math.sin(player.yaw) * cos, Math.sin(player.pitch), -Math.cos(player.yaw) * cos)
    this.origin.set(player.position.x, player.position.y + playerConfig.eyeHeight, player.position.z)
    return this.dir
  }

  // Distance along a ray to the first solid terrain or prop block, or `max`.
  terrainDistance(origin, dir, max) {
    for (let d = SHOT_STEP; d < max; d += SHOT_STEP) {
      if (this.world.isSolidAt(Math.floor(origin.x + dir.x * d), Math.floor(origin.y + dir.y * d), Math.floor(origin.z + dir.z * d))) return d
    }
    return max
  }

  fire(item) {
    const { player, zombies, effects } = this
    this.cooldown = 1 / item.fireRate
    this.mags[item.id] = this.ammoInMag - 1
    player.shoot()
    sound.shot(Math.min(1, item.damage * (item.pellets ?? 1) / 60))
    zombies.alert(player.position, item.pellets ? 42 : 36)
    player.character.updateMatrixWorld(true)

    const base = this.shotBase.copy(this.aim())
    const origin = this.shotOrigin.copy(this.origin)
    // The muzzle is at the weapon's tip, which is in front of the hand.
    player.hand.getWorldPosition(this.muzzle)
    this.muzzle.addScaledVector(base, 0.55)
    effects.flash(this.muzzle)
    // A shot that starts inside a wall (hand pushed through it) would never reach anything.
    if (this.world.isSolidAt(Math.floor(origin.x), Math.floor(origin.y), Math.floor(origin.z))) return

    const pellets = item.pellets ?? 1
    const spread = (item.spread ?? 1) * Math.PI / 180 * (player.sprinting ? 2 : 1)
    const dealt = this.dealt
    dealt.clear()
    const side = this.shotSide.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw))
    const up = this.shotUp.crossVectors(side, base).normalize()
    for (let i = 0; i < pellets; i++) {
      const dir = this.shotDir.copy(base)
      // A random point in a small cone around the aim direction.
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread
      dir.addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize()

      const wall = this.terrainDistance(origin, dir, item.range)
      const hit = zombies.raycast(origin, dir, wall)
      const reach = hit ? hit.distance : wall
      this.end.copy(origin).addScaledVector(dir, reach)
      if (i < 3 || pellets === 1) effects.tracer(this.muzzle, this.end)
      if (hit) {
        const falloff = item.pellets ? Math.max(0.35, 1 - hit.distance / item.range) : 1
        const amount = item.damage * (hit.head ? HEAD_BONUS : 1) * falloff
        const entry = dealt.get(hit.zombie) ?? { amount: 0, head: false }
        entry.amount += amount
        entry.head ||= hit.head
        dealt.set(hit.zombie, entry)
      } else if (reach < item.range) {
        effects.dust.emit(this.end.x - dir.x * 0.1, this.end.y - dir.y * 0.1, this.end.z - dir.z * 0.1, 3, { speed: 1, spread: 1.6, size: 0.06, life: 0.4 })
      }
    }
    for (const [zombie, { amount, head }] of dealt) this.strike(zombie, amount, head, item.knockback ?? 2)
    // Chamber a new round only if there is one; otherwise the next click says it is empty.
    if (this.ammoInMag <= 0) this.reload()
  }

  strike(zombie, amount, head, knockback) {
    const killed = this.zombies.damage(zombie, amount, this.player.position, knockback)
    sound.hit(0.6)
    this.hitMarker = 1
    this.hitKind = killed ? 'kill' : head ? 'head' : 'hit'
    this.markEl.style.color = killed ? '#ff4040' : head ? '#ffd24a' : '#fff'
    if (this.onHitMarker) this.onHitMarker(head, killed)
  }

  swingMelee(item) {
    this.cooldown = item.swingTime
    if (item === FISTS) {
      this.player.punch(this.punchSide, item.swingTime)
      this.punchSide = -this.punchSide
    } else this.player.swing(item.swingTime)
    sound.swing(item === FISTS ? 0.5 : 1)
    this.pendingHit = { time: item.swingTime * (item.hitAt ?? 0.42), item }
    this.zombies.alert(this.player.position, item.alertRadius ?? 14)
  }

  // The strike moment of a swing: hits the closest zombie inside a cone in front of the player.
  resolveMelee(item) {
    const { player, zombies } = this
    const dir = this.aim()
    let best = null
    for (const zombie of zombies.list) {
      if (zombie.dead) continue
      const dx = zombie.position.x - player.position.x, dz = zombie.position.z - player.position.z
      const distance = Math.hypot(dx, dz) - zombie.half
      if (distance > item.reach) continue
      const dy = zombie.position.y + zombie.height * 0.5 - (player.position.y + 0.9)
      if (Math.abs(dy) > 1.6) continue
      const facing = (dx * dir.x + dz * dir.z) / (Math.hypot(dx, dz) * Math.hypot(dir.x, dir.z) || 1)
      if (facing < 0.55) continue
      if (!best || distance < best.distance) best = { zombie, distance }
    }
    if (best) this.strike(best.zombie, item.damage, false, item.knockback ?? 4)
    else sound.click(0.4)
  }

  update(dt) {
    const item = this.weapon
    const { player } = this
    if (this.cooldown > 0) this.cooldown -= dt
    if (this.survival.dead) { this.triggerHeld = false; this.triggerFresh = false }

    if (this.pendingHit) {
      this.pendingHit.time -= dt
      if (this.pendingHit.time <= 0) { this.resolveMelee(this.pendingHit.item); this.pendingHit = null }
    }

    if (this.reloading > 0) {
      this.reloading -= dt
      // The gun dips and tilts while it is reloaded.
      const progress = 1 - this.reloading / this.reloadTime
      player.hand.rotation.x = Math.sin(Math.min(1, progress) * Math.PI) * 0.9
      if (this.reloading <= 0) { this.finishReload(); player.hand.rotation.x = 0 }
    }

    if (item && this.canAct() && this.cooldown <= 0 && this.reloading <= 0 && (this.triggerFresh || (this.triggerHeld && item.auto))) {
      if (item.type === 'gun') {
        if (this.ammoInMag > 0) this.fire(item)
        else if (this.triggerFresh) { sound.click(); this.cooldown = 0.25; this.reload() }
      } else if ((item.type === 'melee' || item.type === 'fist') && this.pendingHit === null) {
        this.swingMelee(item)
      }
    }
    this.triggerFresh = false

    // Feedback overlays.
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8)
    this.flashEl.style.opacity = this.flashEnabled ? String(this.damageFlash) : '0'
    this.hitMarker = Math.max(0, this.hitMarker - dt * 6)
    this.markEl.style.opacity = String(this.hitMarker)
    this.effects.update(dt)
  }
}
