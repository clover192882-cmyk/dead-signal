import config from '../configs/useitem.json'
import { ITEMS } from './items.js'

// Sizes follow the window (vmin = 1% of the smaller side, clamp keeps them readable and not huge).
// The ring sits on the crosshair; the label sits just below it.
const STYLE = `
.useRing{position:fixed;left:50%;top:50%;z-index:17;display:none;pointer-events:none;
  width:clamp(46px,9vmin,76px);height:clamp(46px,9vmin,76px);transform:translate(-50%,-50%);border-radius:50%;
  background:conic-gradient(#7dffb0 calc(var(--p, 0) * 1turn), rgba(255,255,255,.2) 0);
  -webkit-mask:radial-gradient(circle, transparent 56%, #000 58%);mask:radial-gradient(circle, transparent 56%, #000 58%)}
.useLabel{position:fixed;left:50%;top:calc(50% + clamp(34px,6vmin,52px));z-index:17;display:none;pointer-events:none;transform:translateX(-50%);
  padding:.25em .8em;border-radius:6px;background:#000a;color:#fff;font:600 clamp(11px,2.2vmin,15px) system-ui,sans-serif;white-space:nowrap}
.useRing.on,.useLabel.on{display:block}
`

// Hold the fire button (left mouse, or Fire on a touch screen) while a consumable is in your hand to use it.
// A ring fills at the crosshair, and the item is used when it is full. Letting go early, switching slot, a
// menu opening or dying cancels it, so a tap in a fight never wastes a medkit. It does nothing when the
// item would not help (every stat it restores is already full).
export class UseItem {
  constructor({ inventory, survival, combat }) {
    Object.assign(this, { inventory, survival, combat })
    this.active = false
    this.hold = 0
    this.slot = -1
    this.holdSeconds = config.holdSeconds // how long the button is held; a setting (settings.js)

    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)
    this.ring = document.createElement('div')
    this.ring.className = 'useRing'
    this.label = document.createElement('div')
    this.label.className = 'useLabel'
    document.body.append(this.ring, this.label)

    window.addEventListener('mousedown', (event) => { if (event.button === 0) this.press() })
    window.addEventListener('mouseup', (event) => { if (event.button === 0) this.release() })
    window.addEventListener('blur', () => this.release())
  }

  // True when the item in hand is something the button uses (not a weapon).
  get usable() {
    const item = this.inventory.heldItem
    return !!item && item.type === 'consumable' && Object.keys(item.effects).some((stat) => this.survival[stat] < this.survival.max)
  }

  press() {
    if (this.active || !this.combat.canAct() || !this.usable) return
    this.active = true
    this.hold = 0
    this.slot = this.inventory.selected
    this.label.textContent = `Using ${this.inventory.heldItem.name}`
    this.show(true)
  }

  release() {
    if (!this.active) return
    this.active = false
    this.show(false)
  }

  show(on) {
    this.ring.classList.toggle('on', on)
    this.label.classList.toggle('on', on)
    if (!on) this.ring.style.setProperty('--p', 0)
  }

  // Per frame, while the game runs.
  update(dt) {
    if (!this.active) return
    const { inventory, survival } = this
    // Cancel if the situation changed under the hold.
    if (!this.combat.canAct() || inventory.selected !== this.slot || !this.usable) return this.release()
    this.hold += dt
    this.ring.style.setProperty('--p', Math.min(1, this.hold / this.holdSeconds).toFixed(3))
    if (this.hold < this.holdSeconds) return
    const item = ITEMS[inventory.slots[this.slot].id]
    survival.apply(item.effects)
    inventory.consume(this.slot)
    this.release()
  }
}
