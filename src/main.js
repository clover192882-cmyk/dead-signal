import { Clock } from 'three'
import { createRenderer } from './scripts/renderer.js'
import { PlayerControls } from './scripts/controls.js'
import { Player } from './scripts/player.js'
import { loadSkin } from './scripts/character.js'
import { Profiler } from './scripts/profiler.js'
import { loadAtlas } from './scripts/atlas.js'
import { loadCarModels } from './scripts/cars.js'
import { World } from './scripts/world.js'
import { FramePacer } from './scripts/framePacer.js'
import { AdaptiveResolution } from './scripts/adaptiveResolution.js'
import { Inventory } from "./scripts/inventory.js"
import { Survival } from "./scripts/survival.js"
import { GameUI } from "./scripts/ui.js"
import { Effects } from './scripts/effects.js'
import { Zombies } from './scripts/zombies.js'
import { Combat } from './scripts/combat.js'
import { Rescue } from './scripts/rescue.js'
import { GameSave } from './scripts/save.js'
import { Menu } from './scripts/menu.js'
import { Cutscene } from './scripts/cutscene.js'
import { TouchControls } from './scripts/touch.js'
import { SunFlare } from './scripts/sunflare.js'
import { UseItem } from './scripts/useItem.js'
import { applyAll } from './scripts/settings.js'
import performanceConfig from './configs/performance.json'

// If the game cannot start (no WebGL, or a file failed to load) show a message, not a blank page.
function showStartupError(error) {
  console.error(error)
  const box = document.querySelector('#app') ?? document.body
  const noGl = /webgl/i.test(String(error?.message ?? error))
  box.innerHTML = `<div style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px;box-sizing:border-box;text-align:center;color:#fff;background:#141110;font-family:system-ui,sans-serif">
    <h1 style="margin:0;font-size:clamp(22px,6vmin,40px)">Dead Signal could not start</h1>
    <p style="margin:0;max-width:30em;font-size:clamp(14px,2.8vmin,18px);line-height:1.5;opacity:.85">${noGl
      ? 'This game needs WebGL, and your browser is not providing it. Try turning on hardware acceleration in the browser settings, updating the browser, or opening the game in Chrome, Edge or Firefox.'
      : 'Something went wrong while loading the game. Check your connection and reload the page.'}</p>
    <button style="margin-top:6px;padding:8px 20px;font:inherit;cursor:pointer" onclick="location.reload()">Reload</button></div>`
}
window.addEventListener('unhandledrejection', (event) => { if (!window.__menu) showStartupError(event.reason) })

let rendering
try {
  rendering = createRenderer(document.querySelector('#app'))
} catch (error) {
  showStartupError(error)
  throw error
}
const { renderer, scene, camera, maxPixelRatio, sky } = rendering
const player = new Player(camera, await loadSkin())
scene.add(player.character)
const controls = new PlayerControls(player, renderer.domElement)
const profiler = new Profiler(renderer, camera)
const [atlas, carModels] = await Promise.all([loadAtlas(), loadCarModels()])
const world = new World(scene, atlas, carModels)
const inventory = new Inventory()
const survival = new Survival()
const effects = new Effects(scene)
const zombies = new Zombies({ scene, world, player, survival, effects })
const combat = new Combat({ player, world, inventory, zombies, survival, effects, controls })
combat.prewarm(renderer, scene, camera) // compile the effect and weapon shaders now, not on the first shot
// One restart for both the death screen (ui.js) and the rescue screen (rescue.js).
const restart = () => { survival.reset(); player.reset(); zombies.clear(); zombies.killed.clear(); combat.reset(); rescue.reset() }
const ui = new GameUI({ player, controls, world, inventory, survival, onRestart: restart })
const rescue = new Rescue({ scene, world, player, survival, zombies, onRestart: restart })
// Quit and continue: the run is autosaved to IndexedDB (see save.js). The start menu (menu.js) offers
// Continue or New game, and the game stays frozen behind it until one is chosen.
const save = new GameSave({ player, survival, inventory, rescue, zombies, combat })
save.saveOnExit()
const cutscene = new Cutscene({ scene, world, player }) // the opening: the player comes round beside their wrecked truck
const menu = new Menu({ canvas: renderer.domElement, controls, survival, rescue, save, restart, cutscene })
menu.refresh()
document.querySelector('#loading')?.remove() // everything has loaded and the menu is up, so the page's "Loading..." line goes
// On-screen controls for phones and tablets (shown only on touch devices, or with ?touch=1 in the address).
const sunFlare = new SunFlare({ scene, camera, world }) // the sun's lens flare: a screen-space effect that follows the camera
const useItem = new UseItem({ inventory, survival, combat }) // hold the fire button with food or medicine in hand to use it
const touch = new TouchControls({ controls, player, combat, menu, survival, rescue, ui })
menu.touch = touch
touch.useItem = useItem
// Settings (see settings.js): the menu shows them and applies changes through these objects. The view distance's
// default is read now, before a saved setting can change it, so "Reset to defaults" has something to go back to.
const resolution = new AdaptiveResolution(renderer, maxPixelRatio, performanceConfig.maxFps)
menu.game = {
  controls, touch, camera, player, sunFlare, world, profiler, renderer, resolution, combat, useItem,
  skyUniforms: sky.uniforms, defaultView: world.viewRadius, maxPixelRatioStart: maxPixelRatio,
}
applyAll(menu.game)
controls.onInteract = () => ui.interact()
const clock = new Clock()
const pacer = new FramePacer(renderer.getContext())

// Handles for the dev tools (dev/live.mjs), so features can be toggled and measured.
window.__renderer = renderer
window.__scene = scene
window.__world = world
window.__camera = camera
window.__player = player
window.__controls = controls
window.__pacer = pacer
window.__resolution = resolution
window.__inventory = inventory
window.__survival = survival
window.__ui = ui
window.__zombies = zombies
window.__combat = combat
window.__rescue = rescue
window.__save = save
window.__menu = menu
window.__useItem = useItem
window.__touch = touch
window.__sunFlare = sunFlare
window.__cutscene = cutscene

renderer.setAnimationLoop((now) => {
  // A frame is skipped before any work is done while the GPU is still busy with earlier ones (see framePacer.js).
  if (!pacer.ready(now)) return
  const dt = clock.getDelta()
  // Cap dt so a background tab doesn't cause a big jump on return.
  // The game is frozen while the start or pause menu is open (the world keeps streaming behind it).
  if (!menu.open) {
    controls.update(Math.min(dt, 0.1), world)
    player.update(Math.min(dt, 0.1))
    survival.update(Math.min(dt, 0.1))
    zombies.update(Math.min(dt, 0.1))
    combat.update(Math.min(dt, 0.1))
    useItem.update(Math.min(dt, 0.1))
    rescue.update(Math.min(dt, 0.1))
    save.update(Math.min(dt, 0.1))
  }
  cutscene.update(Math.min(dt, 0.1)) // drives the player and camera while the opening plays (the game is frozen)
  touch.update()
  ui.update()
  world.update(camera, dt)
  world.updateOcclusion(camera)
  sky.update(camera, now / 1000)
  sunFlare.update(dt)
  profiler.set('chunks', world.chunks.size)
  profiler.set('queued', world.queue.length)
  profiler.set('quads', world.quadCount)
  profiler.set('occluded', world.hidden ?? 0)
  profiler.set('res', `${(resolution.ratio).toFixed(2)}x${resolution.gpuMs === null ? '' : `  gpu ${resolution.gpuMs.toFixed(1)} ms`}`)
  resolution.begin()
  renderer.render(scene, camera)
  resolution.end()
  pacer.frameDone()
  resolution.update(dt)
  profiler.update(dt)
})
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
      console.warn('Offline support could not be started', error)
    })
  })
}

