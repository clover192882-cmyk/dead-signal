import { setMasterVolume, setMuted } from './audio.js'
import atmosphereConfig from '../configs/atmosphere.json'
import useItemConfig from '../configs/useitem.json'
import sunflareConfig from '../configs/sunflare.json'
import { atmosphereUniforms } from './sky.js'

// The player's settings, in one place. Each one is kept in localStorage (so it stays between visits) and applied
// to the game through the object that owns it. menu.js shows them in the Settings window, one tab per category;
// main.js calls applyAll() once at start, so saved values take effect before the first frame.
//
// Each entry: tab (the category), key, label, kind ('range' or 'check'), and for ranges: min, max, step and unit.
// `def` is the default. A few have no fixed default (def omitted) because the device decides: the touch controls,
// the view distance and the resolution scale. Their defaults are read from the game (see defaultValue).
// `hint` is a short line shown under the setting.
export const TABS = ['Graphics', 'Sound', 'Controls', 'Other']

export const DEFINITIONS = [
  // ---- Graphics
  { tab: 'Graphics', group: 'Picture', key: 'scale', label: 'Resolution scale', kind: 'range', min: 50, max: 100, step: 5, unit: '%', hint: 'Lower is faster. Adaptive resolution lowers it further when the game is slow.' },
  { tab: 'Graphics', group: 'Picture', key: 'adaptive', label: 'Adaptive resolution', kind: 'check', def: true, hint: 'Lowers the picture size by itself when the frame rate drops.' },
  { tab: 'Graphics', group: 'Picture', key: 'fov', label: 'Field of view', kind: 'range', min: 60, max: 100, step: 5, unit: '°', def: 70 },
  { tab: 'Graphics', group: 'Picture', key: 'view', label: 'View distance', kind: 'range', min: 3, max: 8, step: 1, unit: ' chunks', hint: 'How far you can see. The biggest lever for speed.' },
  { tab: 'Graphics', group: 'Look', key: 'brightness', label: 'Brightness', kind: 'range', min: 60, max: 160, step: 5, unit: '%', def: 100 },
  { tab: 'Graphics', group: 'Look', key: 'saturation', label: 'Color', kind: 'range', min: 0, max: 150, step: 5, unit: '%', def: 100, hint: '0% is black and white.' },
  { tab: 'Graphics', group: 'Look', key: 'haze', label: 'Haze', kind: 'range', min: 0, max: 200, step: 10, unit: '%', def: 100, hint: 'The dust in the air that hides the distance.' },
  { tab: 'Graphics', group: 'Sky and effects', key: 'clouds', label: 'Cloud cover', kind: 'range', min: 0, max: 100, step: 5, unit: '%', def: 100 },
  { tab: 'Graphics', group: 'Sky and effects', key: 'smoke', label: 'Smoke on the skyline', kind: 'range', min: 0, max: 150, step: 10, unit: '%', def: 100 },
  { tab: 'Graphics', group: 'Sky and effects', key: 'flare', label: 'Sun lens flare', kind: 'check', def: true },
  { tab: 'Graphics', group: 'Sky and effects', key: 'flareStrength', label: 'Lens flare strength', kind: 'range', min: 20, max: 200, step: 10, unit: '%', def: 100 },
  { tab: 'Graphics', group: 'Sky and effects', key: 'damageFlash', label: 'Red flash when hurt', kind: 'check', def: true },
  { tab: 'Graphics', group: 'Sky and effects', key: 'bob', label: 'Camera bob when walking', kind: 'range', min: 0, max: 200, step: 10, unit: '%', def: 100, hint: '0% keeps the view steady.' },
  // ---- Sound
  { tab: 'Sound', group: 'Volume', key: 'volume', label: 'Master volume', kind: 'range', min: 0, max: 100, step: 5, unit: '%', def: 100 },
  { tab: 'Sound', group: 'Volume', key: 'mute', label: 'Mute all sound', kind: 'check', def: false },
  // ---- Controls
  { tab: 'Controls', group: 'Looking', key: 'look', label: 'Look speed', kind: 'range', min: 40, max: 200, step: 10, unit: '%', def: 100 },
  { tab: 'Controls', group: 'Looking', key: 'invertY', label: 'Invert vertical look', kind: 'check', def: false },
  { tab: 'Controls', group: 'Moving', key: 'autoJump', label: 'Jump up one-block steps by itself', kind: 'check', def: true },
  { tab: 'Controls', group: 'Items', key: 'useTime', label: 'Hold time to use items', kind: 'range', min: 3, max: 20, step: 1, unit: ' tenths of a second', def: 9, hint: 'How long you hold the button to use food or medicine.' },
  { tab: 'Controls', group: 'Touch', key: 'touch', label: 'On-screen touch controls', kind: 'check' },
  // ---- Other
  { tab: 'Other', group: 'Developer', key: 'stats', label: 'Show performance stats', kind: 'check', def: false, hint: 'Frame rate and draw counts, top left. F3 also toggles it.' },
]

const PREFIX = 'p2-setting-'

function read(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function saveSetting(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)) } catch { /* storage can be blocked */ }
}

export function clearSettings() {
  try { for (const d of DEFINITIONS) localStorage.removeItem(PREFIX + d.key) } catch { /* storage can be blocked */ }
}

export const definitionOf = (key) => DEFINITIONS.find((d) => d.key === key)

// The value to show for a setting right now. `game` holds the objects the settings act on.
export function currentValue(key, game) {
  if (key === 'touch') return !!game.touch?.enabled // the touch controls remember their own choice (touch.js)
  const saved = read(key)
  if (saved !== undefined) return saved
  return defaultValue(key, game)
}

// The value a setting goes back to on "Reset to defaults".
export function defaultValue(key, game) {
  if (key === 'view') return game.defaultView
  if (key === 'scale') return Math.round(game.resolution.maxRatio / game.maxPixelRatioStart * 100 / 5) * 5
  return definitionOf(key).def
}

// The sky's own numbers, from atmosphere.json. A setting is a multiple of them (100% = the game's own look).
const sky = atmosphereConfig

// Applies one setting to the game.
export function applySetting(key, value, game) {
  const { controls, touch, camera, player, sunFlare, world, profiler, renderer, resolution, combat, useItem } = game
  const u = atmosphereUniforms
  switch (key) {
    // ---- Graphics
    case 'scale': {
      // The most pixels the game may draw, as a share of the device's own best. Adaptive resolution still
      // works below it. maxPixelRatioStart is the ratio the game started with on this device.
      const ratio = game.maxPixelRatioStart * (value / 100)
      resolution.maxRatio = ratio
      resolution.minRatio = Math.min(resolution.minRatio, ratio)
      resolution.apply(ratio)
      break
    }
    case 'adaptive': resolution.setEnabled(value); break
    case 'fov':
      player.baseFov = value // the player eases the camera towards this (plus a sprint boost) every frame
      camera.fov = value
      camera.updateProjectionMatrix()
      break
    case 'view': world.setViewRadius(value); break
    case 'brightness': u.uExposure.value = sky.grade.exposure * (value / 100); break
    case 'saturation': u.uSaturation.value = sky.grade.saturation * (value / 100); break
    case 'haze': u.uHazeDensity.value = sky.haze.density * (value / 100); break
    case 'clouds': game.skyUniforms.uCloudCover.value = sky.clouds.cover * (value / 100); break
    case 'smoke': game.skyUniforms.uSmoke.value = sky.smoke.amount * (value / 100); break
    case 'flare': sunFlare.setEnabled(value); break
    case 'flareStrength': sunFlare.strength = sunflareConfig.strength * (value / 100); break
    case 'damageFlash': combat.flashEnabled = value; break
    case 'bob': player.bobScale = value / 100; break
    // ---- Sound
    case 'volume': setMasterVolume(value / 100); break
    case 'mute': setMuted(value); break
    // ---- Controls
    case 'look':
      controls.lookScale = value / 100
      if (touch) touch.lookScale = value / 100
      break
    case 'invertY':
      controls.invertY = value
      if (touch) touch.invertY = value
      break
    case 'autoJump': controls.autoJump = value; break
    case 'useTime': useItem.holdSeconds = value / 10; break
    case 'touch': touch?.setEnabled(value); break
    // ---- Other
    case 'stats': profiler.setVisible(value); break
    default: break
  }
}

// Applies the settings the player has changed. Settings never changed keep the game's own defaults.
export function applyAll(game) {
  for (const d of DEFINITIONS) {
    if (d.key === 'touch') continue // touch.js restores its own choice
    const saved = read(d.key)
    if (saved !== undefined) applySetting(d.key, saved, game)
  }
}

// The default for hold time comes from the config so the two can never disagree.
definitionOf('useTime').def = Math.round(useItemConfig.holdSeconds * 10)
