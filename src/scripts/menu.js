import config from '../configs/menu.json'
import { asset } from './assetUrl.js'
import playerConfig from '../configs/player.json'
import { DEFINITIONS, TABS, applySetting, clearSettings, currentValue, defaultValue, saveSetting } from './settings.js'
import { setAmbientPlaying } from './audio.js'

const STYLE = `
/* Sizes follow the window: vmin is 1% of the smaller side, so everything shrinks on small screens in
   either orientation, and clamp() keeps it readable and not huge on big ones. If the content is still
   taller than the window (a short landscape phone), the menu scrolls instead of being cut off. */
.menu{position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:safe center;
  gap:clamp(6px,1.6vmin,10px);box-sizing:border-box;
  padding:max(16px,env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) max(16px,env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));overflow-y:auto;
  background:radial-gradient(ellipse at center,rgba(0,0,0,.42),rgba(0,0,0,.18) 90%),url(${asset('images/menu-background.jpg')}) center/cover #120c0a;color:#fff;
  font-family:system-ui,sans-serif;z-index:60;text-align:center;user-select:none}
.menu.show{display:flex}
.menu h1{margin:0;max-width:100%;font-size:clamp(26px,8vmin,72px);letter-spacing:.1em;overflow-wrap:anywhere;
  text-shadow:0 0 18px rgba(125,255,176,.35)}
.menu .sub{margin:0 0 clamp(4px,2vmin,18px);opacity:.75;font-size:clamp(12px,2.4vmin,17px)}
.menu button{flex:none;width:min(260px,80vw);padding:clamp(7px,1.6vmin,10px) 0;font:600 clamp(14px,2.8vmin,17px) system-ui,sans-serif;
  color:#fff;cursor:pointer;background:rgba(10,8,8,.62);border:1px solid rgba(255,255,255,.4);border-radius:6px;backdrop-filter:blur(2px)}
.menu button:hover,.menu button:focus-visible{background:rgba(125,255,176,.22);border-color:#7dffb0;outline:none}
.menu button small{display:block;font-weight:400;font-size:.72em;opacity:.7}
/* Pause mode: not a full page. The live game stays visible, dimmed, behind a small window in the middle. The
   title and the subtitle give way to a "Paused" heading, and the buttons sit in a panel. */
.menu.pause{background:rgba(0,0,0,.5);justify-content:center}
.menu .pauseWin{display:none}
.menu.pause > h1,.menu.pause > .sub,.menu.pause > button{display:none}
.menu.pause .pauseWin{display:flex;flex-direction:column;align-items:stretch;gap:clamp(6px,1.4vmin,10px);box-sizing:border-box;
  width:min(340px,100%);max-height:100%;overflow-y:auto;padding:clamp(12px,2.6vmin,20px);background:#1a1d21;
  border:1px solid rgba(255,255,255,.25);border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.menu .pauseWin h2{margin:0 0 .2em;text-align:center;font-size:clamp(18px,3.6vmin,26px);letter-spacing:.08em;text-transform:uppercase}
.menu .pauseWin button{width:100%}
/* Pop-up windows (How to play, Settings): a dimmed layer over the menu with a panel in the middle. The panel is
   capped to the window and scrolls inside, so it fits a phone on its side too. */
.menu .dialog{position:fixed;inset:0;z-index:2;display:none;align-items:center;justify-content:center;box-sizing:border-box;
  padding:max(clamp(8px,3vmin,24px),env(safe-area-inset-top,0px)) max(clamp(8px,3vmin,24px),env(safe-area-inset-right,0px)) max(clamp(8px,3vmin,24px),env(safe-area-inset-bottom,0px)) max(clamp(8px,3vmin,24px),env(safe-area-inset-left,0px));background:rgba(0,0,0,.62)}
.menu .dialog.show{display:flex}
.menu .panelWin{display:flex;flex-direction:column;box-sizing:border-box;width:min(480px,100%);max-height:100%;
  background:#1a1d21;border:1px solid rgba(255,255,255,.25);border-radius:10px;text-align:left;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.menu .panelWin header{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;
  padding:clamp(8px,1.8vmin,14px) clamp(10px,2.4vmin,18px);border-bottom:1px solid rgba(255,255,255,.15)}
.menu .panelWin h2{margin:0;font-size:clamp(16px,3.2vmin,22px)}
.menu .panelWin header button{width:auto;padding:.3em .9em;font-size:clamp(12px,2.4vmin,15px)}
.menu .panelWin .body{flex:1;min-height:0;overflow-y:auto;padding:clamp(8px,1.8vmin,14px) clamp(10px,2.4vmin,18px);
  font-size:clamp(12px,2.4vmin,15px);line-height:1.55}
.menu .panelWin footer{flex:none;display:flex;justify-content:space-between;gap:10px;padding:clamp(8px,1.6vmin,12px) clamp(10px,2.4vmin,18px);
  border-top:1px solid rgba(255,255,255,.15)}
.menu .panelWin footer button{width:auto;padding:.4em 1.1em;font-size:clamp(12px,2.4vmin,15px)}
.menu .keys{display:grid;grid-template-columns:auto 1fr;column-gap:clamp(10px,2.4vmin,18px);row-gap:.35em}
.menu .keys b{color:#7dffb0;white-space:nowrap}
.menu .group{margin:.9em 0 .4em;font-size:.82em;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.65}
.menu .group:first-child{margin-top:0}
.menu .row{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:.3em 0}
.menu .row.check{cursor:pointer}
.menu .row span{flex:0 0 42%}
.menu .row input[type=range]{flex:1 1 0;min-width:0;accent-color:#7dffb0}
.menu .row output{min-width:4.2em;text-align:right;opacity:.85}
.menu .row.check span{flex:1 1 auto}
.menu .row input[type=checkbox]{flex:none;width:1.2em;height:1.2em;accent-color:#7dffb0}
.menu .note{margin:.6em 0 0;font-size:.85em;opacity:.6}
.menu .tabs{flex:none;display:flex;gap:4px;padding:clamp(6px,1.2vmin,10px) clamp(10px,2.4vmin,18px) 0;border-bottom:1px solid rgba(255,255,255,.15)}
.menu .tabs button{flex:1 1 0;width:auto;padding:.45em 0;font-size:clamp(12px,2.4vmin,15px);border-radius:6px 6px 0 0;border-bottom:none;background:transparent}
.menu .tabs button.on{background:rgba(125,255,176,.2);border-color:#7dffb0}
.menu .tabPage{display:none}
.menu .tabPage.on{display:block}
.menu .hint{display:block;margin:-.1em 0 .3em;font-size:.82em;opacity:.55}
`

const keyName = (code) => code.replace(/^Key|^Digit/, '')
const format = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.ceil(seconds) % 60).padStart(2, '0')}`

// What the touch controls do, for the "How to play" panel on a phone or tablet.
const HELP_TOUCH = [
  ['Left stick', 'walk (push it to the edge to sprint)'],
  ['Drag', 'drag anywhere else on the screen to look'],
  ['Fire', 'shoot or swing; hold it to use food or medicine in your hand'],
  ['Jump / Reload', 'the round buttons on the right'],
  ['Use', 'open chests and interact'],
  ['Dots button', 'open the inventory (next to the hotbar)'],
  ['Tap a slot', 'choose what you hold'],
  ['II', 'pause'],
]

const HELP = [
  ['W A S D', 'move (double-tap to sprint)'],
  ['Space', 'jump'],
  ['Mouse', 'look around; left button fires or swings'],
  ['Hold left mouse', 'use the food, drink or medicine in your hand'],
  ['R', 'reload'],
  [keyName(playerConfig.interactKey), 'open chests, interact'],
  ['Tab / I', 'bag'],
  ['1 - 5', 'choose a hotbar slot'],
  [keyName(playerConfig.toggleViewKey), 'first / third person'],
  ['Esc', 'pause'],
]

// The start menu and the pause menu. While either is open the game is frozen: main.js skips the
// simulation when `menu.open` is true. Continue restores the saved run (save.js), New Game starts a
// fresh one and deletes the save. Saving stays off until the player picks one of them.
export class Menu {
  constructor({ canvas, controls, survival, rescue, save, restart, cutscene }) {
    Object.assign(this, { canvas, controls, survival, rescue, save, restart, cutscene })
    this.open = true
    this.mode = 'title' // 'title' or 'pause'

    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.append(style)

    this.el = document.createElement('div')
    this.el.className = 'menu show'
    document.body.append(this.el)
    // A setting changed: apply it, remember it, and update the number next to a slider.
    const changed = (event) => {
      const key = event.target.dataset?.setting
      if (!key || !this.game) return
      const def = DEFINITIONS.find((d) => d.key === key)
      const value = def.kind === 'check' ? event.target.checked : Number(event.target.value)
      applySetting(key, value, this.game)
      if (key !== 'touch') saveSetting(key, value)
      const out = event.target.parentElement.querySelector('output')
      if (out) out.textContent = `${value}${def.unit}`
      if (key === 'touch') this.render(), this.openDialog('settings') // the How to play list changes with the device
    }
    this.el.addEventListener('input', (event) => { if (event.target.type === 'range') changed(event) })
    this.el.addEventListener('change', (event) => { if (event.target.type === 'checkbox') changed(event) })
    // Clicking the dimmed area outside a window closes it.
    this.el.addEventListener('mousedown', (event) => { if (event.target.classList?.contains('dialog')) this.closeDialog() })
    this.el.addEventListener('click', (event) => {
      const button = event.target.closest('button')
      const action = button?.dataset.action
      if (action) this[action](button.dataset.tab)
    })

    // Esc releases the mouse. If that was not because a panel (bag, chest) opened or the run ended,
    // it was the player asking for a pause. ui.js sets controls.paused before it releases the mouse.
    document.addEventListener('pointerlockchange', () => {
      if (this.touch?.enabled) return // on touch there is no mouse capture; the pause button opens the menu
      if (document.pointerLockElement || this.open || this.controls.paused) return
      if (this.survival.dead || this.rescue.over) return
      this.pause()
    })

    // P pauses and resumes (Esc also pauses, through the mouse being released, see above). Esc closes an open
    // window (How to play, Settings) first.
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Escape' && this.dialog) { event.preventDefault(); this.closeDialog(); return }
      if (this.dialog) return // typing in a window (a slider's arrow keys) must not trigger the shortcuts below
      if (event.code !== 'KeyP' || event.repeat) return
      if (this.open && this.mode === 'pause') this.resume()
      else if (!this.open && !this.controls.paused) this.pause()
    })

    controls.paused = true
    this.render()
  }

  async refresh() {
    this.saved = await this.save.peek()
    this.render()
  }

  render() {
    const saved = this.saved
    this.el.classList.toggle('pause', this.mode === 'pause')
    const pauseButtons = '<button data-action="resume">Resume</button><button data-action="openSettings">Settings</button><button data-action="openHelp">How to play</button><button data-action="quit">Save and quit to menu</button>'
    const titleButtons = `${saved ? `<button data-action="continueGame">Continue<small>${saved.phase === 'extract' ? 'extraction in progress' : `rescue in ${format(saved.remaining)}`}</small></button>` : ''}
         <button data-action="newGame">New game</button><button data-action="openSettings">Settings</button><button data-action="openHelp">How to play</button>`
    this.el.innerHTML = `<h1>${config.title}</h1><p class="sub">${config.subtitle}</p>${this.mode === 'pause' ? '' : titleButtons}
      <div class="pauseWin"><h2>Paused</h2>${pauseButtons}</div>${this.helpDialog()}${this.settingsDialog()}`
  }

  // The How to play window: the controls for this device.
  helpDialog() {
    const rows = (this.touch?.enabled ? HELP_TOUCH : HELP).map(([key, text]) => `<b>${key}</b><span>${text}</span>`).join('')
    return `<div class="dialog" data-dialog="help" role="dialog" aria-modal="true" aria-label="How to play"><div class="panelWin">
      <header><h2>How to play</h2><button data-action="closeDialog">Close</button></header>
      <div class="body"><div class="keys">${rows}</div>
        <p class="note">Survive until the helicopter's countdown ends, then reach the green light before it leaves.</p></div></div></div>`
  }

  // The Settings window: every setting, grouped. Changes apply at once and are remembered.
  settingsDialog() {
    const game = this.game
    this.tab ??= TABS[0]
    const row = (d) => {
      const value = game ? currentValue(d.key, game) : d.def
      const hint = d.hint ? `<small class="hint">${d.hint}</small>` : ''
      if (d.kind === 'check') return `<label class="row check"><span>${d.label}</span><input type="checkbox" data-setting="${d.key}" ${value ? 'checked' : ''}></label>${hint}`
      return `<label class="row"><span>${d.label}</span><input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${value}" data-setting="${d.key}"><output>${value}${d.unit}</output></label>${hint}`
    }
    const page = (tab) => {
      let group = ''
      const rows = DEFINITIONS.filter((d) => d.tab === tab).map((d) => {
        const head = d.group !== group ? `<div class="group">${d.group}</div>` : ''
        group = d.group
        return head + row(d)
      }).join('')
      return `<div class="tabPage ${tab === this.tab ? 'on' : ''}" data-page="${tab}">${rows}</div>`
    }
    const tabs = TABS.map((tab) => `<button data-action="setTab" data-tab="${tab}" class="${tab === this.tab ? 'on' : ''}">${tab}</button>`).join('')
    return `<div class="dialog" data-dialog="settings" role="dialog" aria-modal="true" aria-label="Settings"><div class="panelWin">
      <header><h2>Settings</h2><button data-action="closeDialog">Close</button></header>
      <div class="tabs">${tabs}</div>
      <div class="body">${TABS.map(page).join('')}<p class="note">Changes apply at once and are remembered.</p></div>
      <footer><button data-action="resetSettings">Reset to defaults</button><button data-action="closeDialog">Done</button></footer></div></div>`
  }

  openDialog(name) {
    this.el.querySelector(`[data-dialog="${name}"]`)?.classList.add('show')
    this.dialog = name
  }

  // Shows one category of the Settings window.
  setTab(tab) {
    this.tab = tab
    for (const el of this.el.querySelectorAll('.tabs button')) el.classList.toggle('on', el.dataset.tab === tab)
    for (const el of this.el.querySelectorAll('.tabPage')) el.classList.toggle('on', el.dataset.page === tab)
  }

  openHelp() { this.openDialog('help') }
  openSettings() { this.openDialog('settings') }

  closeDialog() {
    this.el.querySelector('.dialog.show')?.classList.remove('show')
    this.dialog = null
  }

  // Back to the game's own defaults for every setting.
  resetSettings() {
    if (!this.game) return
    clearSettings()
    for (const d of DEFINITIONS) {
      if (d.key === 'touch') continue // the device decides; the checkbox stays as it is
      applySetting(d.key, defaultValue(d.key, this.game), this.game)
    }
    this.render()
    this.openDialog('settings')
  }

  show(mode) {
    setAmbientPlaying(false)
    this.mode = mode
    this.open = true
    this.controls.paused = true
    // While paused the game is frozen and its state is valid, so saving stays on (closing the tab
    // keeps it). On the title screen it is off, so the fresh state never overwrites a saved run.
    this.save.active = mode === 'pause'
    this.el.classList.add('show')
    this.render()
  }

  // Called by the buttons: all of them run from a click, which is what lets the mouse be captured again.
  hide() {
    this.open = false
    this.controls.paused = false
    this.el.classList.remove('show')
    setAmbientPlaying(true)
    if (!this.touch?.enabled) this.canvas.requestPointerLock() // a phone has no pointer lock; asking only makes the browser warn
  }

  // Opens the pause menu. The mouse is released first: while it is captured a click cannot reach a button.
  pause() {
    if (this.open || this.survival.dead || this.rescue.over) return
    if (document.pointerLockElement) document.exitPointerLock()
    this.show('pause')
  }

  resume() {
    this.save.active = true
    this.hide()
  }

  async continueGame() {
    if (await this.save.load()) {
      this.save.active = true
      this.hide()
    } else {
      this.saved = null // the save turned out to be unusable
      this.render()
    }
  }

  async newGame() {
    await this.save.clear()
    this.restart()
    this.el.classList.remove('show') // the cutscene plays over the live game world, so the menu must not show through
    await this.cutscene.play() // how the player gets to their truck; the game stays frozen until it ends or is skipped
    this.save.active = true
    this.hide()
  }

  async quit() {
    await this.save.save() // saving is still on here, because the pause menu keeps it on
    this.show('title')
    await this.refresh()
  }
}
