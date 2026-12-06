import { ITEMS } from './items.js'
import { lootFor } from './items.js'
import { HOTBAR } from './inventory.js'
import { weaponIcon } from './weapons.js'

const STYLE = `
:root{--slot:clamp(32px,4.2vmin,44px);--gap:clamp(3px,.5vmin,5px);--fs:clamp(10px,1.5vmin,13px);--edge:clamp(8px,1.6vmin,16px)}
.hud,.panel,.death{font-family:system-ui,Segoe UI,sans-serif;color:#eee;font-size:var(--fs)}
/* Layers: touch controls 15, HUD 16 (so the hotbar and bag button stay tappable above them), rescue timer 20,
   bag and chest panel 30, death screen 35, end screens 40, menus 60 and up. */
.hud{position:fixed;inset:0;pointer-events:none;user-select:none;z-index:16}
.hud *,.panel *{box-sizing:border-box}
/* Pause button, top right. It is hidden while a menu or panel is open (the HUD hides it with .noPause), and on
   a touch device the touch controls have their own pause button in the same place (see touch.js). */
.hud .pauseBtn{position:absolute;top:calc(var(--edge) + env(safe-area-inset-top,0px));right:calc(var(--edge) + env(safe-area-inset-right,0px));width:calc(var(--slot) * .9);height:calc(var(--slot) * .9);padding:0;
  display:flex;align-items:center;justify-content:center;gap:calc(var(--slot) * .1);color:#eee;font-family:inherit;cursor:pointer;
  background:#000a;border:2px solid #fff3;border-radius:5px;pointer-events:auto}
.hud .pauseBtn:hover,.hud .pauseBtn:focus-visible{border-color:#7dffb0;outline:none}
.hud .pauseBtn i{display:block;width:calc(var(--slot) * .12);height:calc(var(--slot) * .38);background:currentColor;border-radius:1px}
.hud.noPause .pauseBtn{display:none}
.crosshair{position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-2px;border-radius:50%;background:#fffa;box-shadow:0 0 0 1px #0007}
.prompt{position:absolute;left:50%;top:58%;transform:translateX(-50%);padding:.4em .9em;background:#000a;border:1px solid #fff4;border-radius:6px;font-size:calc(var(--fs)*1.15);white-space:nowrap;display:none}
.prompt b{display:inline-block;padding:0 .5em;margin-right:.5em;background:#fff;color:#111;border-radius:3px}
.stats{position:absolute;left:calc(var(--edge) + env(safe-area-inset-left,0px));top:calc(var(--edge) + env(safe-area-inset-top,0px));width:clamp(110px,18vmin,170px);display:grid;gap:3px}
.stat{height:clamp(11px,1.9vmin,15px);background:#0008;border:1px solid #fff3;border-radius:3px;position:relative;overflow:hidden}
.stat i{position:absolute;inset:0 auto 0 0;display:block}
.stat span{position:absolute;left:5px;top:0;font-size:calc(var(--fs)*.85);line-height:calc(clamp(11px,1.9vmin,15px) - 2px);text-shadow:0 0 3px #000}
.hotbar{position:absolute;left:50%;bottom:calc(var(--edge) + env(safe-area-inset-bottom,0px));transform:translateX(-50%);display:flex;gap:var(--gap)}
/* The bag button sits just right of the hotbar. --hbn is the number of hotbar slots (set from HOTBAR in the
   constructor), so its place follows the hotbar's width at every window size. */
.hud .bagBtn{position:absolute;bottom:calc(var(--edge) + env(safe-area-inset-bottom,0px));left:calc(50% + (var(--hbn) * var(--slot) + (var(--hbn) - 1) * var(--gap)) / 2 + var(--gap) * 2);
  padding:0;color:#eee;font-family:inherit;cursor:pointer}
.hud .bagBtn:hover,.hud .bagBtn:focus-visible{border-color:#7dffb0;outline:none}
.hud .bagBtn .k{left:auto;right:3px;top:1px}
/* The three-dots icon, drawn in CSS so it scales with the button and needs no image. */
.bagBtn .dots{display:flex;gap:calc(var(--slot) * .09);align-items:center}
.bagBtn .dots i{display:block;width:calc(var(--slot) * .15);height:calc(var(--slot) * .15);border-radius:50%;background:#eee}
.hud .bagBtn:hover .dots i{background:#7dffb0}
.slot{width:var(--slot);height:var(--slot);flex:none;background:#000a;border:2px solid #fff3;border-radius:5px;position:relative;display:flex;align-items:center;justify-content:center;font-size:calc(var(--slot)*.5);line-height:1;pointer-events:auto}
.slot.sel{border-color:#ffd24a;box-shadow:0 0 6px #ffd24a88}
.slot.item{cursor:pointer}.slot.item:hover{border-color:#fff9}
.slot .n{position:absolute;right:3px;bottom:1px;font-size:max(9px,calc(var(--slot)*.27));font-weight:700;text-shadow:0 0 3px #000}
.slot .k{position:absolute;left:3px;top:1px;font-size:max(8px,calc(var(--slot)*.22));opacity:.6}
.ammo{position:absolute;right:calc(var(--edge) + env(safe-area-inset-right,0px));bottom:calc(var(--edge) + env(safe-area-inset-bottom,0px));font-size:calc(var(--fs)*1.4);font-weight:700;text-shadow:0 0 4px #000;text-align:right;max-width:28vw}
.ammo small{display:block;font-size:calc(var(--fs)*.85);font-weight:400;opacity:.8}
/* Layout: the boxes are laid out in a wrapping row, and margin:auto on each box centres it while there is room.
   When the content is taller than the window, auto margins collapse to 0 and the panel scrolls from its real top
   (centring with align-content:center would push the top above the screen where scrolling cannot reach it). */
.panel{position:fixed;inset:0;z-index:30;display:none;flex-wrap:wrap;align-items:flex-start;justify-content:center;gap:calc(var(--gap)*3);padding:var(--edge);overflow:auto;background:#000b;pointer-events:auto;overscroll-behavior:contain}
.panel.show{display:flex}
.box{background:#1a1d21;border:1px solid #fff3;border-radius:8px;padding:calc(var(--gap)*2.5);max-width:100%;margin-block:auto}
.box h2{margin:0 0 .6em;font-size:calc(var(--fs)*1.2);display:flex;justify-content:space-between;align-items:center;gap:1em}
.box button{background:#2d6cdf;border:0;color:#fff;padding:.3em .9em;border-radius:4px;cursor:pointer;font-size:var(--fs)}
.box button:hover{background:#3d7cef}
.grid{display:grid;grid-template-columns:repeat(5,var(--slot));gap:var(--gap)}
.state{font-size:calc(var(--fs)*.85);font-weight:400;opacity:.75;white-space:nowrap}
.empty{grid-column:1/-1;opacity:.6}
/* The bag panel is split into labelled sections, so it is clear where an item lives: the hotbar (the 5 slots
   at the bottom of the screen, used with keys 1-5) and the bag behind it. */
.secTitle{margin:.7em 0 .35em;font-size:calc(var(--fs)*.85);font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.7;display:flex;justify-content:space-between;gap:1em}
.secTitle:first-of-type{margin-top:0}
.secTitle small{font-weight:400;letter-spacing:0;text-transform:none;opacity:.8}
.panel .slot.sel{border-color:#ffd24a;box-shadow:0 0 6px #ffd24a88}
.panel .slot.pick{border-color:#7dffb0;box-shadow:0 0 0 2px #7dffb055}
.panel .slot.hot{border-color:#ffd24a66}
.panel .slot img{width:90%;height:90%;object-fit:contain}
/* The detail area: what the picked item is, what it does, and one clear button for what a click will do. It is
   filled by tapping a slot, so it works on touch, where there is no hover. */
.detail{margin-top:.8em;width:calc(var(--slot)*5 + var(--gap)*4);min-height:calc(var(--slot)*1.9);padding:.55em .65em;border-radius:6px;background:#0006;border:1px solid #fff2;line-height:1.4}
.detail b{display:block;font-size:calc(var(--fs)*1.1)}
.detail .stat2{opacity:.8}
.detail .none{opacity:.55}
.detail .actions{display:flex;gap:.5em;flex-wrap:wrap;margin-top:.5em}
.box .detail button{padding:.4em .9em}
.box .detail button.alt{background:#3b4048}
.how{margin-top:.7em;width:calc(var(--slot)*5 + var(--gap)*4);font-size:calc(var(--fs)*.9);opacity:.75;line-height:1.4}
.how b{opacity:1;color:#7dffb0}
.death{position:fixed;inset:0;z-index:35;display:none;flex-direction:column;align-items:center;justify-content:center;background:#300c;color:#fff;pointer-events:auto;text-align:center;padding:var(--edge)}
.death.show{display:flex}.death h1{font-size:clamp(28px,8vmin,54px);margin:0 0 8px}.death button{padding:.6em 1.6em;font-size:calc(var(--fs)*1.2);border:0;border-radius:6px;cursor:pointer}
/* Short windows (a phone on its side, a small browser window): the panel needs to fit about 3 rows of slots, the
   detail area and the title. Slots shrink with the height of the window, and the long explanation is dropped. */
@media (max-height:520px){
  .panel{--slot:clamp(26px,min(4.2vmin,7.6vh),44px);padding:calc(var(--edge)*.6)}
  .box{padding:calc(var(--gap)*1.6)}
  .box h2{margin-bottom:.35em}
  .secTitle{margin:.4em 0 .2em}
  .how{display:none}
  .detail{margin-top:.5em;min-height:0;padding:.35em .5em}
}
@media (max-aspect-ratio:1/1),(max-width:560px){
  /* Narrow or tall windows: the top is crowded (stat bars, rescue timer), so the ammo sits just above the hotbar. */
  .ammo{bottom:calc(var(--slot) + var(--edge) * 2 + 6px);right:50%;transform:translateX(50%);text-align:center;max-width:90vw}
}
`

const STAT_COLORS = { health: '#d9463e', hunger: '#c98b3c', hydration: '#4aa3df', sanity: '#b45ad4' }

// A weapon shows its 3D-model picture; everything else keeps its emoji glyph.
function iconHtml(item) {
  const url = weaponIcon(item.id)
  return url ? `<img src="${url}" alt="" draggable="false" style="width:84%;height:84%;image-rendering:pixelated">` : item.glyph
}

// What an item is and does, in plain words. `bare` leaves out the name (the detail area prints it itself).
function describe(item, bare = false) {
  if (!item) return ''
  const name = bare ? '' : `${item.name}: `
  if (item.type === 'gun') return `${name}${item.damage}${item.pellets ? `x${item.pellets}` : ''} damage a shot, ${item.fireRate} shots a second, holds ${item.magazine} rounds. Uses ${ITEMS[item.ammo].name.toLowerCase()}.`
  if (item.type === 'melee') return `${name}${item.damage} damage, close range${item.level ? ` (${item.level} tier)` : ''}.`
  if (item.type === 'consumable') return `${name}${Object.entries(item.effects).map(([k, v]) => `+${v} ${k}`).join(', ')} when used.`
  if (item.type === 'ammo') return `${name}ammunition. Reload a ${Object.values(ITEMS).filter((i) => i.ammo === item.id).map((i) => i.name).join(' or ') || 'gun'} with it.`
  return bare ? '' : item.name
}

// All the on-screen interface: stat bars, hotbar, chest prompt, the chest panel and the bag.
export class GameUI {
  constructor({ player, controls, world, inventory, survival, onRestart }) {
    Object.assign(this, { player, controls, world, inventory, survival, onRestart })
    this.openChest = null
    this.bagOpen = false

    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)

    this.hud = document.createElement('div')
    this.hud.className = 'hud'
    this.hud.innerHTML = `<div class="crosshair"></div><div class="prompt"><b>E</b><span>Open chest</span></div>
      <div class="stats"></div><div class="hotbar"></div><button class="pauseBtn" title="Pause (P or Esc)" aria-label="Pause"><i></i><i></i></button><button class="slot bagBtn" title="Inventory (Tab)" aria-label="Open inventory"><span class="dots"><i></i><i></i><i></i></span><span class="k">Tab</span></button><div class="ammo"></div>`
    this.hud.style.setProperty('--hbn', HOTBAR)
    document.body.append(this.hud)
    this.hud.querySelector('.pauseBtn').addEventListener('click', () => window.__menu?.pause())
    this.hud.querySelector('.bagBtn').addEventListener('click', () => (this.isOpen ? this.close() : this.openBag()))
    this.promptEl = this.hud.querySelector('.prompt')
    this.statsEl = this.hud.querySelector('.stats')
    this.hotbarEl = this.hud.querySelector('.hotbar')
    this.ammoEl = this.hud.querySelector('.ammo')
    for (const stat of Object.keys(STAT_COLORS)) {
      const row = document.createElement('div')
      row.className = 'stat'
      row.innerHTML = `<i style="background:${STAT_COLORS[stat]}"></i><span></span>`
      row.dataset.stat = stat
      this.statsEl.append(row)
    }

    this.panel = document.createElement('div')
    this.panel.className = 'panel'
    this.panel.innerHTML = `<div class="box chestBox" style="display:none"><h2><span>Chest</span><button data-takeall>Take all</button></h2><div class="grid chestGrid"></div></div>
      <div class="box"><h2><span>Inventory</span><span class="state"></span><button data-close>Close</button></h2>
        <div class="secTitle"><span>Hotbar</span><small>the 5 slots on screen</small></div><div class="grid hotGrid"></div>
        <div class="secTitle"><span>Bag</span><small>spare items</small></div><div class="grid bagGrid"></div>
        <div class="detail"></div>
        <div class="how"><b>Tap an item</b> to see what it is, then use the button. Food and medicine are used up. Weapons go to the hotbar (keys 1-5) so you can hold them. Tab or Close shuts this.</div></div>`
    document.body.append(this.panel)
    this.chestBox = this.panel.querySelector('.chestBox')
    this.chestGrid = this.panel.querySelector('.chestGrid')
    this.bagGrid = this.panel.querySelector('.bagGrid')
    this.hotGrid = this.panel.querySelector('.hotGrid')
    this.detailEl = this.panel.querySelector('.detail')
    this.picked = null // { where: 'slot' | 'chest', index } : the item shown in the detail area
    this.stateEl = this.panel.querySelector('.state')
    this.detailEl.addEventListener('click', (event) => {
      const action = event.target.closest('button')?.dataset.action
      if (action) this.act(action)
    })
    this.panel.querySelector('[data-takeall]').addEventListener('click', () => this.takeAll())
    this.panel.querySelector('[data-close]').addEventListener('click', () => this.close()) // a phone has no Tab key

    this.deathEl = document.createElement('div')
    this.deathEl.className = 'death'
    this.deathEl.innerHTML = '<h1>You died</h1><p>The rescue never came for you.</p><button>Try again</button>'
    this.deathEl.querySelector('button').addEventListener('click', () => { this.deathEl.classList.remove('show'); this.onRestart() })
    document.body.append(this.deathEl)

    inventory.onChange(() => this.render())
    window.addEventListener('keydown', (e) => this.onKey(e))
    this.render()
  }

  get isOpen() { return this.bagOpen || this.openChest !== null }

  // Touch controls on: the chest prompt says to tap the Use button instead of pressing E.
  setTouchMode(on) {
    this.promptEl.innerHTML = on ? '<b>Use</b><span>Open chest</span>' : '<b>E</b><span>Open chest</span>'
  }

  onKey(e) {
    if (this.survival.dead) return
    if (e.code === 'Tab' || e.code === 'KeyI') {
      e.preventDefault()
      if (e.repeat) return
      this.isOpen ? this.close() : this.openBag()
      return
    }
    if (e.code === 'Escape' && this.isOpen) { this.close(); return }
    const digit = /^Digit([1-9])$/.exec(e.code)
    if (digit && Number(digit[1]) <= HOTBAR) this.inventory.select(Number(digit[1]) - 1)
  }

  // Called by the controls when E is pressed.
  interact() {
    if (this.survival.dead) return
    if (this.isOpen) { this.close(); return }
    const chest = this.world.interact(this.player.camera)
    if (chest) {
      this.openChest = chest
      this.bagOpen = true
      this.show()
    }
  }

  openBag() {
    this.bagOpen = true
    this.show()
  }

  show() {
    this.controls.paused = true
    if (document.pointerLockElement) document.exitPointerLock()
    this.panel.classList.add('show')
    this.render()
  }

  close() {
    if (this.openChest && this.openChest.opened) this.openChest.toggle()
    this.openChest = null
    this.bagOpen = false
    this.picked = null
    this.controls.paused = false
    this.panel.classList.remove('show')
    this.render()
  }

  takeAll() {
    if (!this.openChest) return
    const loot = lootFor(this.openChest.id)
    for (const stack of loot) stack.count = this.inventory.add(stack.id, stack.count)
    lootFor(this.openChest.id).splice(0, loot.length, ...loot.filter((stack) => stack.count > 0))
    this.render()
  }

  takeOne(index) {
    const loot = lootFor(this.openChest.id)
    const stack = loot[index]
    if (!stack) return
    stack.count = this.inventory.add(stack.id, stack.count)
    if (stack.count <= 0) loot.splice(index, 1)
    this.render()
  }

  // Tapping a slot (or a chest item) only picks it: the detail area then says what it is and offers the
  // actions. Nothing is used or moved by accident, and it works the same with a finger or a mouse.
  clickSlot(index) {
    this.picked = this.inventory.slots[index] ? { where: 'slot', index } : null
    this.render()
  }

  pickChest(index) {
    this.picked = { where: 'chest', index }
    this.render()
  }

  // The stack the picked thing refers to, or null (it may have been used up or taken since).
  pickedStack() {
    const p = this.picked
    if (!p) return null
    if (p.where === 'chest') return this.openChest ? lootFor(this.openChest.id)[p.index] ?? null : null
    return this.inventory.slots[p.index]
  }

  // The buttons offered for the picked item: what a tap on each will do.
  actionsFor(stack) {
    const item = ITEMS[stack.id]
    const p = this.picked
    const out = []
    if (p.where === 'chest') return [{ id: 'take', label: 'Take' }]
    if (item.type === 'consumable') out.push({ id: 'use', label: 'Use' })
    if (item.type === 'gun' || item.type === 'melee') {
      out.push(p.index < HOTBAR
        ? { id: 'hold', label: p.index === this.inventory.selected ? 'Holding' : 'Hold', disabled: p.index === this.inventory.selected }
        : { id: 'tohotbar', label: 'Move to hotbar' })
    } else if (p.index >= HOTBAR) out.push({ id: 'tohotbar', label: 'Move to hotbar', alt: true })
    return out
  }

  act(action) {
    const stack = this.pickedStack()
    if (!stack) { this.picked = null; this.render(); return }
    const p = this.picked
    const item = ITEMS[stack.id]
    if (action === 'take') {
      this.takeOne(p.index)
      this.picked = null
    } else if (action === 'use') {
      this.survival.apply(item.effects)
      this.inventory.consume(p.index)
      if (!this.inventory.slots[p.index]) this.picked = null
    } else if (action === 'hold') {
      this.inventory.select(p.index)
    } else if (action === 'tohotbar') {
      const free = this.inventory.slots.slice(0, HOTBAR).findIndex((s) => s === null)
      const target = free >= 0 ? free : this.inventory.selected
      this.inventory.swap(p.index, target)
      this.picked = { where: 'slot', index: target }
      if (item.type === 'gun' || item.type === 'melee') this.inventory.select(target)
    }
    this.render()
  }

  // The detail area: name, what it does, and the action buttons.
  renderDetail() {
    const stack = this.pickedStack()
    if (!stack) {
      this.picked = null
      this.detailEl.innerHTML = '<span class="none">Tap an item to see what it does.</span>'
      return
    }
    const item = ITEMS[stack.id]
    const buttons = this.actionsFor(stack)
      .map((a) => `<button data-action="${a.id}" class="${a.alt ? 'alt' : ''}" ${a.disabled ? 'disabled' : ''}>${a.label}</button>`).join('')
    this.detailEl.innerHTML = `<b>${item.name}${stack.count > 1 ? ` x${stack.count}` : ''}</b><div class="stat2">${describe(item, true)}</div>
      <div class="actions">${buttons}</div>`
  }

  cell(slot, extra = '') {
    if (!slot) return `<div class="slot ${extra}"></div>`
    const item = ITEMS[slot.id]
    return `<div class="slot item ${extra}" style="color:${item.color}" title="${describe(item)}" data-tip="${describe(item)}">${iconHtml(item)}${slot.count > 1 ? `<span class="n">${slot.count}</span>` : ''}</div>`
  }

  // The bottom-right readout: the held item, and for a gun the rounds in the magazine / its size, plus
  // spare rounds in the bag. The magazine lives in combat.js (window.__combat), so this runs every frame.
  renderAmmo() {
    const inv = this.inventory
    const held = inv.heldItem
    const mag = held && held.type === 'gun' ? window.__combat?.ammoInMag : undefined
    const spare = held && held.type === 'gun' ? inv.count(held.ammo) : 0
    const key = `${held?.id}|${mag}|${spare}`
    if (key === this.ammoKey) return
    this.ammoKey = key
    if (held && held.type === 'gun') {
      const magText = mag === undefined ? '' : ` ${mag} / ${held.magazine}`
      this.ammoEl.innerHTML = `${held.name}${magText}<small>${spare} ${ITEMS[held.ammo].name.toLowerCase()} in bag</small>`
    } else this.ammoEl.textContent = held ? held.name : ''
  }

  render() {
    const inv = this.inventory
    this.hotbarEl.innerHTML = ''
    for (let i = 0; i < HOTBAR; i++) {
      const wrap = document.createElement('div')
      wrap.innerHTML = this.cell(inv.slots[i], i === inv.selected ? 'sel' : '')
      const el = wrap.firstElementChild
      el.insertAdjacentHTML('afterbegin', `<span class="k">${i + 1}</span>`)
      // With the bag open a click uses or moves the item; while playing, a tap picks the slot (touch has no 1-5 keys).
      el.addEventListener('click', () => (this.isOpen ? this.clickSlot(i) : this.inventory.select(i)))
      this.hotbarEl.append(el)
    }
    this.ammoKey = null
    this.renderAmmo()

    // The panel shows the hotbar again (the real one is dimmed behind it), labelled, so you can see where an
    // item landed. The item you tapped is outlined green; the weapon you are holding is outlined gold.
    const mark = (i, extra) => `${extra} ${this.picked?.where === 'slot' && this.picked.index === i ? 'pick' : ''}`
    this.hotGrid.innerHTML = ''
    for (let i = 0; i < HOTBAR; i++) {
      const wrap = document.createElement('div')
      wrap.innerHTML = this.cell(inv.slots[i], mark(i, `hot ${i === inv.selected ? 'sel' : ''}`))
      const el = wrap.firstElementChild
      el.insertAdjacentHTML('afterbegin', `<span class="k">${i + 1}</span>`)
      el.addEventListener('click', () => this.clickSlot(i))
      this.hotGrid.append(el)
    }
    this.bagGrid.innerHTML = ''
    for (let i = HOTBAR; i < inv.slots.length; i++) {
      const wrap = document.createElement('div')
      wrap.innerHTML = this.cell(inv.slots[i], mark(i, ''))
      const el = wrap.firstElementChild
      el.addEventListener('click', () => this.clickSlot(i))
      this.bagGrid.append(el)
    }

    this.chestBox.style.display = this.openChest ? '' : 'none'
    if (this.openChest) {
      const loot = lootFor(this.openChest.id)
      this.chestGrid.innerHTML = ''
      if (loot.length === 0) this.chestGrid.innerHTML = '<div class="empty">Empty</div>'
      loot.forEach((stack, i) => {
        const wrap = document.createElement('div')
        wrap.innerHTML = this.cell(stack)
        const el = wrap.firstElementChild
        if (this.picked?.where === 'chest' && this.picked.index === i) el.classList.add('pick')
        el.addEventListener('click', () => this.pickChest(i))
        this.chestGrid.append(el)
      })
    }
    this.renderDetail()
  }

  // Per-frame: stat bars, and the "Press E" prompt when a chest is in reach.
  update() {
    const { survival } = this
    this.renderAmmo()
    // The pause button shows only while the game runs: not behind a menu, the bag or chest panel, the opening
    // cutscene or an end screen, and not on touch (the touch controls have their own pause button).
    const menu = window.__menu
    const hidePause = !!menu?.open || this.isOpen || survival.dead || !!window.__rescue?.over || !!window.__cutscene?.playing || !!window.__touch?.enabled
    if (hidePause !== this.pauseHidden) { this.pauseHidden = hidePause; this.hud.classList.toggle('noPause', hidePause) }
    // Write to the page only when a number changes: assigning textContent or a style replaces nodes and dirties
    // layout even when the value is the same, which cost about 0.5 ms a frame (more on a phone). The bar is
    // rounded to a whole percent, and the bag's summary line is only written while the bag is open.
    for (const row of this.statsEl.children) {
      const stat = row.dataset.stat
      const value = survival[stat]
      const shown = Math.ceil(value)
      const percent = Math.round((value / survival.max) * 100)
      if (row.dataset.shown !== String(shown)) { row.dataset.shown = String(shown); row.lastElementChild.textContent = `${stat} ${shown}` }
      if (row.dataset.percent !== String(percent)) { row.dataset.percent = String(percent); row.firstElementChild.style.width = `${percent}%` }
    }
    if (this.isOpen) {
      const text = `HP ${Math.ceil(survival.health)} · Food ${Math.ceil(survival.hunger)} · Water ${Math.ceil(survival.hydration)} · Sanity ${Math.ceil(survival.sanity)}`
      if (text !== this.stateText) { this.stateText = text; this.stateEl.textContent = text }
    }
    const near = !this.isOpen && !survival.dead && this.world.findChest(this.player.camera)
    if (!!near !== this.promptShown) { this.promptShown = !!near; this.promptEl.style.display = near ? 'block' : 'none' }
    if (survival.dead && !this.deathEl.classList.contains('show')) {
      this.close()
      if (document.pointerLockElement) document.exitPointerLock()
      this.deathEl.classList.add('show')
    }
  }
}
