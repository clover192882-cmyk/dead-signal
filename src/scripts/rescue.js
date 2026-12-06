import { CylinderGeometry, Mesh, MeshBasicMaterial } from 'three'
import config from '../configs/rescue.json'
import { surfaceHeight } from './terrain.js'
import { WATER } from './blocks.js'

const STYLE = `
/* Sizes follow the window: vmin is 1% of the smaller side, so text and padding shrink on small
   screens in either orientation, and clamp() keeps them readable and not huge on big ones. */
.rescueTimer{position:fixed;top:max(8px,1.6vmin);left:50%;transform:translateX(-50%);box-sizing:border-box;
  width:max-content;max-width:calc(100vw - 16px);padding:clamp(3px,.8vmin,5px) clamp(8px,2.4vmin,14px);border-radius:6px;
  background:rgba(0,0,0,.55);color:#fff;font:600 clamp(12px,3.2vmin,18px)/1.35 system-ui,sans-serif;z-index:20;
  pointer-events:none;text-align:center;overflow-wrap:anywhere}
@media (max-aspect-ratio:1/1),(max-width:560px){
  /* Narrow or tall windows: the stat bars (top left, see ui.js) take the width, so the timer sits just below them. */
  .rescueTimer{top:calc(var(--edge,8px) + 4 * clamp(11px,1.9vmin,15px) + 9px + 6px)}
}
.rescueTimer.warn{color:#ff7a5c}
.rescueTimer.extract{color:#7dffb0}
.rescueTimer small{display:block;font-size:.76em;font-weight:500;opacity:.9}
.rescueEnd{position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:safe center;
  gap:clamp(6px,1.6vmin,10px);box-sizing:border-box;padding:16px;overflow-y:auto;
  background:rgba(0,0,0,.72);color:#fff;font-family:system-ui,sans-serif;z-index:40;text-align:center}
.rescueEnd.show{display:flex}
.rescueEnd h1{margin:0;font-size:clamp(26px,7vmin,48px)}
.rescueEnd p{margin:0;max-width:34em;font-size:clamp(13px,2.6vmin,17px)}
.rescueEnd.won h1{color:#7dffb0}
.rescueEnd.lost h1{color:#ff7a5c}
.rescueEnd ul{list-style:none;margin:clamp(2px,1vmin,6px) 0 clamp(4px,1.4vmin,10px);padding:0;opacity:.9;font-size:clamp(13px,2.6vmin,17px)}
.rescueEnd button{padding:clamp(6px,1.4vmin,8px) clamp(14px,3vmin,20px);font:inherit;font-size:clamp(14px,2.8vmin,17px);cursor:pointer}
`

const format = (seconds) => {
  const s = Math.ceil(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// The run's objective. Phases:
//   survive - the countdown runs; stay alive.
//   extract - the countdown hit zero: a helicopter landing zone is marked with a light beam and the
//             player must reach it and stay inside for holdSeconds before the extraction time runs out.
//   won / lost - the run is over (lost if extraction time runs out; death is handled by survival/ui).
// The clock stops when the player dies. Reads survival.dead, zombies.kills and player.position.
export class Rescue {
  constructor({ scene, world, player, survival, zombies, onRestart }) {
    Object.assign(this, { scene, world, player, survival, zombies, onRestart })
    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)

    this.timerEl = document.createElement('div')
    this.timerEl.className = 'rescueTimer'
    document.body.append(this.timerEl)

    this.endEl = document.createElement('div')
    this.endEl.className = 'rescueEnd'
    document.body.append(this.endEl)
    this.endEl.addEventListener('click', (event) => { if (event.target.tagName === 'BUTTON') this.onRestart() })

    // One shared beam for the whole game: a tall, unlit, translucent cylinder (a single draw call).
    const { extraction } = config
    this.beam = new Mesh(
      new CylinderGeometry(extraction.radius * 0.25, extraction.radius * 0.25, 240, 12, 1, true),
      new MeshBasicMaterial({ color: extraction.beamColor, transparent: true, opacity: 0.35, depthWrite: false }),
    )
    this.beam.frustumCulled = false
    this.beam.visible = false
    scene.add(this.beam)

    this.text = ''
    this.reset()
  }

  get over() { return this.phase === 'won' || this.phase === 'lost' }

  reset() {
    this.phase = 'survive'
    this.remaining = config.durationSeconds
    this.extraction = null // { x, z, y }
    this.hold = 0
    this.elapsed = 0
    this.beam.visible = false
    this.endEl.classList.remove('show')
    this.render()
  }

  // Restores a saved run (see save.js).
  restore({ phase, remaining, extraction, hold, elapsed }) {
    this.phase = phase === 'extract' ? 'extract' : 'survive'
    this.remaining = remaining
    this.extraction = extraction ?? null
    this.hold = hold ?? 0
    this.elapsed = elapsed ?? 0
    if (this.phase === 'extract' && !this.extraction) this.startExtraction()
    this.placeBeam()
    this.render()
  }

  state() {
    return { phase: this.phase, remaining: this.remaining, extraction: this.extraction, hold: this.hold, elapsed: this.elapsed }
  }

  // Picks a landing zone 50-80 blocks away, on dry open ground. The ring is scanned from a start angle
  // derived from where the player stands, so the choice does not need Math.random.
  pickZone() {
    const { player, world } = this
    const [near, far] = config.extraction.distance
    const start = Math.abs(Math.sin(player.position.x * 12.9898 + player.position.z * 78.233)) * Math.PI * 2
    for (let i = 0; i < 48; i++) {
      const angle = start + (i / 48) * Math.PI * 2
      const dist = near + ((i * 7) % 10) / 10 * (far - near)
      const x = Math.floor(player.position.x + Math.cos(angle) * dist)
      const z = Math.floor(player.position.z + Math.sin(angle) * dist)
      const y = surfaceHeight(x, z)
      // Dry ground with open air above it (not inside a building, not under a roof, not water).
      let clear = world.isTerrainSolidAt(x, y - 1, z) && world.terrain(x, y - 1, z) !== WATER && world.terrain(x, y, z) !== WATER
      for (let dy = 0; dy < 6 && clear; dy++) if (world.isTerrainSolidAt(x, y + dy, z)) clear = false
      if (clear) return { x: x + 0.5, z: z + 0.5, y }
    }
    return { x: player.position.x + near, z: player.position.z, y: player.position.y } // fallback: straight ahead
  }

  startExtraction() {
    this.phase = 'extract'
    this.remaining = config.extraction.seconds
    this.hold = 0
    this.extraction = this.pickZone()
    this.placeBeam()
  }

  placeBeam() {
    if (!this.extraction) return
    this.beam.position.set(this.extraction.x, this.extraction.y + 120, this.extraction.z)
    this.beam.visible = this.phase === 'extract'
  }

  update(dt) {
    if (this.survival.dead) {
      // The death screen (ui.js) takes over: hide the beam and the timer behind it. reset() brings them back.
      if (this.beam.visible || this.timerEl.textContent) { this.beam.visible = false; this.timerEl.textContent = ''; this.text = '' }
      return
    }
    if (this.over) return
    this.elapsed += dt
    if (this.phase === 'survive') {
      this.remaining = Math.max(0, this.remaining - dt)
      if (this.remaining <= 0) this.startExtraction()
    } else {
      this.remaining = Math.max(0, this.remaining - dt)
      const { x, z } = this.extraction
      const inside = Math.hypot(this.player.position.x - x, this.player.position.z - z) <= config.extraction.radius
      this.hold = inside ? this.hold + dt : 0
      if (this.hold >= config.extraction.holdSeconds) return this.finish('won')
      if (this.remaining <= 0) return this.finish('lost')
    }
    this.render()
  }

  finish(phase) {
    this.phase = phase
    this.beam.visible = false
    const stats = `<ul><li>Survived ${format(this.elapsed)}</li><li>Zombies killed: ${this.zombies.kills}</li></ul>`
    this.endEl.className = `rescueEnd show ${phase}`
    this.endEl.innerHTML = phase === 'won'
      ? `<h1>Rescued!</h1><p>The helicopter lifted off with you aboard.</p>${stats}<button>Play again</button>`
      : `<h1>Left behind</h1><p>The helicopter waited as long as it could, then flew away.</p>${stats}<button>Try again</button>`
    this.timerEl.textContent = ''
    document.exitPointerLock?.() // so the button can be clicked
  }

  // The DOM is only touched when the text changes (about once a second), not every frame.
  render() {
    let text, className
    if (this.over) {
      text = ''
      className = 'rescueTimer'
    } else if (this.phase === 'survive') {
      text = `Rescue in ${format(this.remaining)}`
      className = `rescueTimer${this.remaining <= config.warningSeconds ? ' warn' : ''}`
    } else {
      const { x, z } = this.extraction
      const dist = Math.round(Math.hypot(this.player.position.x - x, this.player.position.z - z))
      const hold = this.hold > 0 ? ` - hold ${Math.ceil(config.extraction.holdSeconds - this.hold)}` : ''
      text = `Helicopter! Reach the green beam: ${dist} m<small>Leaves in ${format(this.remaining)}${hold}</small>`
      className = 'rescueTimer extract'
    }
    if (text === this.text && className === this.timerEl.className) return
    this.text = text
    this.timerEl.className = className
    this.timerEl.innerHTML = text
  }
}
