import { MathUtils } from 'three'

const STORAGE = 'p2-touch'
const MAX_PITCH = MathUtils.degToRad(89)
const LOOK = 0.0045 // radians of turn per pixel dragged
const DEADZONE = 0.3 // stick travel (0..1) before the player moves
const RUN_AT = 0.92 // pushing the stick this far forward sprints

// Sizes follow the window (vmin = 1% of the smaller side, clamp keeps them usable and not huge).
// The controls sit above the hotbar row so they never cover it.
const STYLE = `
.touch{position:fixed;inset:0;z-index:15;display:none;pointer-events:none;touch-action:none;user-select:none;
  -webkit-user-select:none;-webkit-touch-callout:none;
  --btn:clamp(46px,11vmin,72px);--stick:clamp(96px,24vmin,150px);--tedge:clamp(8px,2.2vmin,22px);
  --safe-left:calc(var(--tedge) + env(safe-area-inset-left,0px));--safe-right:calc(var(--tedge) + env(safe-area-inset-right,0px));
  --safe-top:calc(var(--tedge) + env(safe-area-inset-top,0px));
  --lift:calc(var(--slot,32px) + var(--edge,8px) * 2 + 6px + env(safe-area-inset-bottom,0px))}
.touch.on{display:block}
.touch>*{pointer-events:auto;touch-action:none}
.touch .look{position:absolute;inset:0}
.touch .stick{position:absolute;left:var(--safe-left);bottom:var(--lift);width:var(--stick);height:var(--stick);border-radius:50%;
  background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.35)}
.touch .knob{position:absolute;left:50%;top:50%;width:42%;height:42%;margin:-21% 0 0 -21%;border-radius:50%;
  background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.6)}
.touch .knob.run{background:rgba(125,255,176,.55);border-color:#7dffb0}
.touch .btn{position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;border-radius:50%;
  width:var(--btn);height:var(--btn);background:rgba(10,8,8,.5);border:2px solid rgba(255,255,255,.4);color:#fff;
  font:700 calc(var(--btn) * .25) system-ui,sans-serif;text-align:center;line-height:1.05}
.touch .btn.down{background:rgba(125,255,176,.35);border-color:#7dffb0}
.touch .fire{right:var(--safe-right);bottom:var(--lift);width:calc(var(--btn) * 1.4);height:calc(var(--btn) * 1.4)}
.touch .jump{right:calc(var(--safe-right) + var(--btn) * 1.4 + 8px);bottom:var(--lift)}
.touch .reload{right:var(--safe-right);bottom:calc(var(--lift) + var(--btn) * 1.4 + 8px)}
.touch .use{right:calc(var(--safe-right) + var(--btn) * 1.4 + 8px);bottom:calc(var(--lift) + var(--btn) + 8px)}
.touch .pause{top:var(--safe-top);right:var(--safe-right);width:calc(var(--btn) * .7);height:calc(var(--btn) * .7);font-size:calc(var(--btn) * .3)}
`

// Whether to show the touch controls: ?touch=1 or ?touch=0 in the address forces it, then the player's
// own choice (the toggle in the menu, kept in localStorage), then whether the main pointer is a finger.
function initialState() {
  const forced = new URLSearchParams(location.search).get('touch')
  if (forced === '1') return true
  if (forced === '0') return false
  try {
    const saved = localStorage.getItem(STORAGE)
    if (saved === '1') return true
    if (saved === '0') return false
  } catch { /* storage can be blocked */ }
  return window.matchMedia?.('(pointer: coarse)').matches === true
}

// On-screen controls for phones and tablets: a thumb stick (walk, push to the edge to sprint), drag
// anywhere else to look, and buttons for fire, jump, reload, use and pause. They drive the same things
// the keyboard and mouse do: controls.keys for walking, player.yaw/pitch for looking, and combat's
// pressTrigger / releaseTrigger / reload (combat.touch tells it there is no pointer lock). The bag
// button is in the HUD, next to the hotbar (ui.js). Shown only while the game is actually running.
export class TouchControls {
  constructor({ controls, player, combat, menu, survival, rescue, ui }) {
    Object.assign(this, { controls, player, combat, menu, survival, rescue, ui })
    this.enabled = false
    this.shown = false
    this.stickId = null
    this.run = false
    this.lookScale = 1 // set from the pause menu (menu.js)
    this.invertY = false // a setting (settings.js)

    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)
    this.el = document.createElement('div')
    this.el.className = 'touch'
    this.el.innerHTML = `<div class="look"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="btn fire" data-b="fire">Fire</div><div class="btn jump" data-b="jump">Jump</div>
      <div class="btn use" data-b="use">Use</div><div class="btn reload" data-b="reload">Reload</div>
      <div class="btn pause" data-b="pause">II</div>`
    document.body.append(this.el)
    this.stickEl = this.el.querySelector('.stick')
    this.knobEl = this.el.querySelector('.knob')
    this.el.addEventListener('contextmenu', (event) => event.preventDefault())

    this.bindStick()
    this.hold(this.el.querySelector('.look'), { drag: true })
    this.hold(this.el.querySelector('.fire'), {
      drag: true, // keep the thumb on Fire and slide it to aim
      down: () => { this.combat.pressTrigger(); this.useItem?.press() }, // with a weapon it fires; with food or medicine it starts the hold
      up: () => { this.combat.releaseTrigger(); this.useItem?.release() },
    })
    this.hold(this.el.querySelector('.jump'), { down: () => this.controls.keys.add('Space'), up: () => this.controls.keys.delete('Space') })
    this.hold(this.el.querySelector('.use'), { down: () => { this.controls.interactRequested = true } })
    this.hold(this.el.querySelector('.reload'), { down: () => { if (this.combat.canAct()) this.combat.reload() } })
    this.hold(this.el.querySelector('.pause'), { down: () => this.menu.pause() })

    this.setEnabled(initialState(), false)
  }

  // Turn the controls on or off. `remember` keeps the choice for next time.
  setEnabled(on, remember = true) {
    this.enabled = on
    this.combat.touch = on // weapons then work without pointer lock
    this.ui.setTouchMode?.(on)
    if (remember) { try { localStorage.setItem(STORAGE, on ? '1' : '0') } catch { /* storage can be blocked */ } }
    if (!on) this.hide()
  }

  // Pointer handling shared by the buttons and the look area. A finger that goes down on an element
  // stays with it (pointer capture), so sliding off a button does not drop it.
  hold(el, { down, up, drag = false }) {
    const active = new Map() // pointerId -> last x, y
    const end = (event) => {
      if (!active.has(event.pointerId)) return
      active.delete(event.pointerId)
      el.classList.remove('down')
      up?.()
    }
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault() // also stops the browser sending a fake mouse click after the touch
      el.setPointerCapture?.(event.pointerId)
      active.set(event.pointerId, [event.clientX, event.clientY])
      if (el.dataset.b) el.classList.add('down')
      down?.()
    })
    el.addEventListener('pointermove', (event) => {
      const last = active.get(event.pointerId)
      if (!last) return
      if (drag) this.look(event.clientX - last[0], event.clientY - last[1])
      last[0] = event.clientX
      last[1] = event.clientY
    })
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  // Dragging turns the view, the same way the mouse does (see controls.js).
  look(dx, dy) {
    if (this.controls.paused) return
    const { player } = this
    player.yaw -= dx * LOOK * this.lookScale
    player.pitch = MathUtils.clamp(player.pitch - (this.invertY ? -1 : 1) * dy * LOOK * this.lookScale, -MAX_PITCH, MAX_PITCH)
  }

  bindStick() {
    const base = this.stickEl
    const move = (event) => {
      const rect = base.getBoundingClientRect()
      const radius = rect.width / 2
      let x = (event.clientX - (rect.left + radius)) / radius
      let y = (event.clientY - (rect.top + radius)) / radius
      const length = Math.hypot(x, y)
      if (length > 1) { x /= length; y /= length }
      this.setStick(x, y)
    }
    base.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      base.setPointerCapture?.(event.pointerId)
      this.stickId = event.pointerId
      move(event)
    })
    base.addEventListener('pointermove', (event) => { if (event.pointerId === this.stickId) move(event) })
    const end = (event) => { if (event.pointerId === this.stickId) { this.stickId = null; this.setStick(0, 0) } }
    base.addEventListener('pointerup', end)
    base.addEventListener('pointercancel', end)
  }

  // The stick becomes the WASD keys (diagonals included). Sprint when pushed to the edge going forward,
  // and it ends once the stick comes back well inside it.
  setStick(x, y) {
    const { keys } = this.controls
    const set = (code, on) => (on ? keys.add(code) : keys.delete(code))
    set('KeyW', y < -DEADZONE)
    set('KeyS', y > DEADZONE)
    set('KeyA', x < -DEADZONE)
    set('KeyD', x > DEADZONE)
    const length = Math.hypot(x, y)
    if (length >= RUN_AT && y < -DEADZONE) this.run = true
    else if (length < 0.6) this.run = false
    if (this.run) this.controls.sprinting = true
    const radius = this.stickEl.clientWidth / 2
    this.knobEl.style.transform = `translate(${x * radius * 0.58}px, ${y * radius * 0.58}px)`
    this.knobEl.classList.toggle('run', this.run)
  }

  // Lets go of everything, so nothing stays held when the controls hide (a menu opens, the player dies).
  hide() {
    this.shown = false
    this.el.classList.remove('on')
    this.stickId = null
    this.setStick(0, 0)
    this.run = false
    this.controls.keys.delete('Space')
    this.combat.releaseTrigger()
  }

  // Per frame (cheap): show the controls only while the game is running, hide them behind menus, the
  // bag and the end screens.
  update() {
    const visible = this.enabled && !this.menu.open && !this.controls.paused && !this.survival.dead && !this.rescue.over
    if (visible === this.shown) return
    if (visible) { this.shown = true; this.el.classList.add('on') } else this.hide()
  }
}
