// The player's settings, in one place. Each one is kept in localStorage (so it stays between visits) and applied
// to the game through the object that owns it. menu.js shows them in the Settings window; main.js calls
// applyAll() once at start, so saved values take effect before the first frame.
//
// Each entry: group, key, label, kind ('range' or 'check'), and for ranges: min, max, step, unit and def.
// 'touch' and 'view' have no fixed default: touch is decided by the device, and the view distance by the
// device's own default (read from the world).
export const DEFINITIONS = [
  { group: 'Controls', key: 'look', label: 'Look speed', kind: 'range', min: 40, max: 200, step: 10, unit: '%', def: 100 },
  { group: 'Controls', key: 'touch', label: 'On-screen touch controls', kind: 'check' },
  { group: 'Display', key: 'fov', label: 'Field of view', kind: 'range', min: 60, max: 100, step: 5, unit: '°', def: 70 },
  { group: 'Display', key: 'flare', label: 'Sun lens flare', kind: 'check', def: true },
  { group: 'Performance', key: 'view', label: 'View distance', kind: 'range', min: 3, max: 8, step: 1, unit: ' chunks' },
  { group: 'Performance', key: 'stats', label: 'Show performance stats', kind: 'check', def: false },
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

// The value to show for a setting right now. `game` holds the objects the settings act on.
export function currentValue(key, game) {
  if (key === 'touch') return !!game.touch?.enabled // the touch controls remember their own choice (touch.js)
  const saved = read(key)
  if (saved !== undefined) return saved
  if (key === 'view') return game.world.viewRadius
  return DEFINITIONS.find((d) => d.key === key).def
}

// The value a setting goes back to on "Reset to defaults".
export function defaultValue(key, game) {
  if (key === 'view') return game.defaultView
  return DEFINITIONS.find((d) => d.key === key).def
}

// Applies one setting to the game.
export function applySetting(key, value, game) {
  const { controls, touch, camera, player, sunFlare, world, profiler } = game
  if (key === 'look') {
    controls.lookScale = value / 100
    if (touch) touch.lookScale = value / 100
  } else if (key === 'touch') {
    touch?.setEnabled(value)
  } else if (key === 'fov') {
    player.baseFov = value // the player eases the camera towards this (plus a sprint boost) every frame
    camera.fov = value
    camera.updateProjectionMatrix()
  } else if (key === 'flare') {
    sunFlare.setEnabled(value)
  } else if (key === 'view') {
    world.setViewRadius(value)
  } else if (key === 'stats') {
    profiler.setVisible(value)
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
