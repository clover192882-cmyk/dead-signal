import { BoxGeometry, Euler, Group, Mesh, MeshBasicMaterial } from 'three'
import config from '../configs/cutscene.json'
import playerConfig from '../configs/player.json'
import rescueConfig from '../configs/rescue.json'
import { surfaceHeight } from './terrain.js'

// Sizes follow the window (vmin = 1% of the smaller side, clamp keeps them readable and not huge).
// The black bars sit above the HUD, so the HUD is hidden for the cutscene.
const STYLE = `
.cutFade{position:fixed;inset:0;background:#000;opacity:1;pointer-events:none;z-index:72;transition:opacity 1.4s ease}
.cutBar{position:fixed;left:0;right:0;background:#000;z-index:73;height:clamp(64px,14vh,120px);transition:height .6s ease;
  display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:0 clamp(10px,3vmin,24px)}
.cutBar.top{top:0;justify-content:flex-end}
.cutBar.bottom{bottom:0}
.cutBar.hide{height:0;overflow:hidden;padding:0}
.cutCaption{margin:0;color:#fff;font:500 clamp(14px,3vmin,22px)/1.4 system-ui,sans-serif;text-align:center;max-width:min(44em,100%);
  opacity:0;transition:opacity .6s ease}
.cutCaption.on{opacity:1}
.cutSkip{flex:none;padding:clamp(5px,1.2vmin,8px) clamp(12px,2.6vmin,18px);font:600 clamp(12px,2.4vmin,15px) system-ui,sans-serif;
  color:rgba(255,255,255,.85);cursor:pointer;background:transparent;border:1px solid rgba(255,255,255,.4);border-radius:6px}
.cutSkip:hover,.cutSkip:focus-visible{background:rgba(125,255,176,.22);border-color:#7dffb0;outline:none}
`

// "{survive}" and "{extract}" in a caption come from rescue.json, so the text always agrees with the game.
const duration = (seconds) => {
  const minutes = seconds / 60
  if (Number.isInteger(minutes)) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  return `${seconds} seconds`
}
const fill = (text) => text
  .replaceAll('{survive}', duration(rescueConfig.durationSeconds))
  .replaceAll('{extract}', duration(rescueConfig.extraction.seconds))

const ease = (t) => t * t * (3 - 2 * t) // smoothstep
const span = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)))
const lerp = (a, b, t) => a + (b - a) * t

// The opening cutscene, played after "New game": the player comes round on the ground at the edge of
// town, stands up, turns, and walks to their wrecked truck. The camera is driven through the player
// (position, yaw, pitch), so the game's own camera and walking animation are used. Skippable with
// Esc, Space, Enter or the Skip button. When it ends the player stands beside the truck, and the
// truck stays there for the whole run (it is created when the game loads, so Continue has it too).
export class Cutscene {
  constructor({ scene, world, player }) {
    Object.assign(this, { scene, world, player })
    this.playing = false
    this.t = 0
    this.done = null

    const [sx, , sz] = playerConfig.startPosition
    const at = ([ox, oz]) => ({ x: sx + ox, z: sz + oz })
    this.truckAt = at(config.truck.offset)
    this.startAt = at(config.start.offset)
    this.endAt = at(config.end.offset)
    this.buildWreck()

    // Where the player stands at the end, and which way they face (towards the truck).
    const ground = (p) => surfaceHeight(Math.floor(p.x), Math.floor(p.z))
    this.startY = ground(this.startAt)
    this.endY = ground(this.endAt)
    const face = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z)) // the camera looks along (-sin yaw, -cos yaw)
    this.endYaw = face(this.endAt, this.truckAt)
    this.startYaw = face(this.startAt, this.truckAt)

    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)
    this.fadeEl = document.createElement('div')
    this.fadeEl.className = 'cutFade'
    this.topEl = document.createElement('div')
    this.topEl.className = 'cutBar top'
    this.topEl.innerHTML = '<button class="cutSkip">Skip</button>'
    this.bottomEl = document.createElement('div')
    this.bottomEl.className = 'cutBar bottom'
    this.captionEl = document.createElement('p')
    this.captionEl.className = 'cutCaption'
    this.bottomEl.append(this.captionEl)
    for (const el of [this.fadeEl, this.topEl, this.bottomEl]) { el.style.display = 'none'; document.body.append(el) }
    this.topEl.querySelector('button').addEventListener('click', () => this.skip())

    this.onKey = (event) => {
      if (!['Escape', 'Space', 'Enter'].includes(event.code)) return
      event.preventDefault()
      event.stopImmediatePropagation() // the game's own key handlers must not see these
      if (!event.repeat) this.skip()
    }
  }

  // The player's truck, wrecked at the edge of town: tilted and slightly sunk, with crates spilled
  // behind it. It shares the car model's geometry and material, so it adds a few draw calls at most.
  buildWreck() {
    const { world, scene } = this
    const models = world.carModels ?? []
    const model = models.find((m) => m.userData.style === config.truck.style) ?? models[0]
    this.wreck = new Group()
    const { x, z } = this.truckAt
    const y = Math.max(...[[-1, -2.5], [1, -2.5], [-1, 2.5], [1, 2.5]].map(([dx, dz]) => surfaceHeight(Math.floor(x + dx), Math.floor(z + dz))))
    this.wreck.position.set(x, y - 0.12, z)
    this.wreck.rotation.order = 'YXZ'
    this.wreck.rotation.set(config.truck.pitch, config.truck.yaw, config.truck.roll)
    if (model) this.wreck.add(model.clone())

    // The truck is solid. world.js only knows the props of its own chunks, so the truck's box (the
    // model's size, turned by its yaw) is added to what boxesNear returns, for the player and zombies.
    const size = model?.userData.size ?? { width: 2, height: 1.8, depth: 5, minY: 0 }
    const c = Math.abs(Math.cos(config.truck.yaw)), s = Math.abs(Math.sin(config.truck.yaw))
    const halfX = (size.width * c + size.depth * s) / 2, halfZ = (size.width * s + size.depth * c) / 2
    const box = { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, minY: y - 0.12, maxY: y - 0.12 + size.height }
    const original = world.boxesNear.bind(world)
    world.boxesNear = (minX, minY, minZ, maxX, maxY, maxZ) => {
      const out = original(minX, minY, minZ, maxX, maxY, maxZ)
      if (maxX > box.minX && minX < box.maxX && maxY > box.minY && minY < box.maxY && maxZ > box.minZ && minZ < box.maxZ) out.push(box)
      return out
    }

    const crate = new BoxGeometry(0.8, 0.8, 0.8)
    const material = new MeshBasicMaterial({ color: 0x6b5a3e })
    for (let i = 0; i < config.crates; i++) {
      const mesh = new Mesh(crate, material)
      const cx = x - 2.2 - i * 0.9, cz = z + 3.2 - (i % 2) * 1.1
      mesh.position.set(cx, surfaceHeight(Math.floor(cx), Math.floor(cz)) + 0.4, cz)
      mesh.rotation.y = 0.5 + i * 0.9
      mesh.rotation.x = i === 1 ? 0.35 : 0
      scene.add(mesh)
    }
    scene.add(this.wreck)
  }

  // Resolves when the cutscene has finished or been skipped.
  play() {
    this.t = 0
    this.playing = true
    this.caption = -1
    for (const el of [this.fadeEl, this.topEl, this.bottomEl]) el.style.display = ''
    this.topEl.classList.remove('hide')
    this.bottomEl.classList.remove('hide')
    this.captionEl.classList.remove('on')
    this.fadeEl.style.transition = 'none'
    this.fadeEl.style.opacity = '1'
    void this.fadeEl.offsetWidth // restart the transition from black
    this.fadeEl.style.transition = ''
    requestAnimationFrame(() => { this.fadeEl.style.opacity = '0' })
    window.addEventListener('keydown', this.onKey, true)
    this.pose(0)
    return new Promise((resolve) => { this.done = resolve })
  }

  update(dt) {
    if (!this.playing) return
    this.t += dt
    this.pose(this.t, dt)
    const { captions } = config
    let index = -1
    captions.forEach((caption, i) => { if (this.t >= caption.at) index = i })
    if (index !== this.caption) {
      this.caption = index
      this.captionEl.classList.remove('on')
      if (index >= 0) setTimeout(() => {
        if (this.caption !== index) return
        this.captionEl.textContent = fill(captions[index].text)
        this.captionEl.classList.add('on')
      }, 250)
    }
    if (this.t >= config.duration) this.finish()
  }

  // The camera and the player at time t: lying looking at the sky, getting up, turning to the truck,
  // then walking to the spot beside it. Position and angles go through the player; the camera height
  // and roll are adjusted after the player's own update.
  pose(t, dt = 0.016) {
    const { player } = this
    const rise = ease(span(t, 1.5, 4.5))
    const turn = ease(span(t, 4.0, 6.5))
    const walk = ease(span(t, 5.0, 10.0))
    const x = lerp(this.startAt.x, this.endAt.x, walk)
    const z = lerp(this.startAt.z, this.endAt.z, walk)
    player.position.set(x, lerp(this.startY, this.endY, walk), z)
    player.velocity.set(0, 0, 0)
    player.onGround = true
    player.flying = false
    player.thirdPerson = false
    player.yaw = lerp(this.startYaw + 1.8, this.endYaw, turn)
    player.pitch = lerp(1.15, 0, rise) + Math.sin(t * 1.3) * 0.03 * (1 - rise)
    player.update(dt)
    const { camera } = player
    camera.position.y -= (1 - rise) * (playerConfig.eyeHeight - 0.35) // lying on the ground, then standing
    camera.rotation.z += Math.sin(t * 0.9) * 0.05 * (1 - rise) // woozy
  }

  skip() {
    if (this.playing) this.finish()
  }

  finish() {
    this.playing = false
    window.removeEventListener('keydown', this.onKey, true)
    const { player } = this
    this.t = config.duration
    this.pose(config.duration)
    player.stopMotion()
    this.fadeEl.style.opacity = '0'
    this.topEl.classList.add('hide')
    this.bottomEl.classList.add('hide')
    this.captionEl.classList.remove('on')
    setTimeout(() => { for (const el of [this.fadeEl, this.topEl, this.bottomEl]) el.style.display = 'none' }, 700)
    this.done?.()
    this.done = null
  }
}
