// Dev tool, not part of the game: draws the inventory icon of every item and is run by
// dev/make-item-icons.mjs, which saves the results as PNG files in public/textures/icon/.
// The game only loads those PNGs (see src/scripts/icons.js).
import { WEAPONS } from '/src/scripts/weapons.js'

// Inventory icons for every item in one consistent pixel-art style.
//
// Each icon is described as a few flat shapes on a 32x32 grid. The shapes are painted at 8x size, then
// sampled down to 32x32 with a hard edge (no blur), which gives crisp pixels with clean diagonals. Then
// two passes give every icon the same look: a bright pixel row along the top edges and a dark one along
// the bottom edges for volume, and a 1 pixel dark outline so it reads on any slot background.
const GRID = 32
const SCALE = 8
const OUTLINE = [24, 18, 15]

const R = (x, y, w, h, c) => ({ k: 'r', a: [x, y, w, h], c })
const RR = (x, y, w, h, r, c) => ({ k: 'rr', a: [x, y, w, h, r], c })
const C = (x, y, r, c) => ({ k: 'e', a: [x, y, r, r], c })
const E = (x, y, rx, ry, c) => ({ k: 'e', a: [x, y, rx, ry], c })
const P = (points, c) => ({ k: 'p', a: points, c })

function paint(ctx, shapes) {
  for (const { k, a, c } of shapes) {
    ctx.fillStyle = c
    ctx.beginPath()
    if (k === 'r') ctx.rect(...a)
    else if (k === 'rr') ctx.roundRect(a[0], a[1], a[2], a[3], a[4])
    else if (k === 'e') ctx.ellipse(a[0], a[1], a[2], a[3], 0, 0, Math.PI * 2)
    else { ctx.moveTo(a[0], a[1]); for (let i = 2; i < a.length; i += 2) ctx.lineTo(a[i], a[i + 1]); ctx.closePath() }
    ctx.fill()
  }
}

// ---------------------------------------------------------------------------------------------
// Consumables and ammunition: hand-placed shapes.
// ---------------------------------------------------------------------------------------------
const SHAPES = {
  medkit: [
    RR(11, 5, 10, 7, 2, '#7d848b'), RR(13, 7, 6, 4, 1, '#3a3f44'), // handle
    RR(4, 10, 24, 18, 3, '#eceff1'), R(4, 10, 24, 4, '#c8ced3'), // case and lid
    R(14, 12, 4, 2, '#8b9298'), // clasp
    R(14, 16, 4, 9, '#d63a33'), R(11.5, 18.5, 9, 4, '#d63a33'), // red cross
  ],
  bandage: [
    E(10, 17, 6, 9, '#f2e2c0'), R(10, 8, 15, 18, '#efdfba'), E(25, 17, 6, 9, '#dcc79b'), // roll
    E(25, 17, 2.6, 4, '#5e4e33'), R(10, 12, 15, 2, '#e2cfa4'), R(10, 20, 15, 2, '#e2cfa4'), // winding and hole
    R(14, 8, 3, 18, '#d9604f'), // red tape
    P([3, 23, 12, 23, 12, 27, 3, 27], '#f2e2c0'), R(3, 25, 9, 1, '#dcc79b'), // loose end
  ],
  water: [
    RR(13, 4, 6, 5, 1, '#2a6fd0'), R(13.5, 8, 5, 3, '#a9dcf5'), // cap and neck
    RR(9, 10, 14, 20, 3, '#8ccdf0'), R(9, 10, 14, 6, '#bde6f8'), // bottle, empty top part
    R(9, 17, 14, 11, '#4aa3df'), // water
    R(9, 20, 14, 5, '#f2f7fa'), R(11, 22, 10, 1.5, '#2b6fb0'), // label
    R(11, 12, 2, 14, '#e6f6fd'), // glint
  ],
  food: [
    E(16, 26, 10, 3.5, '#8a9096'), R(6, 10, 20, 16, '#b4bac0'), E(16, 10, 10, 3.5, '#e2e6e9'), // tin
    E(16, 10, 7, 2, '#a9afb5'), // lid ring
    R(6, 14, 20, 10, '#c0392b'), R(6, 14, 20, 2, '#e05a46'), // red label
    R(10, 17, 12, 2, '#f4dfa2'), R(12, 20.5, 8, 1.5, '#f4dfa2'), // label text
    R(8, 11, 2, 14, '#e8ecee'), // glint
  ],
  energy: [
    E(16, 27, 6, 2.5, '#17803a'), R(10, 8, 12, 19, '#2cb24c'), E(16, 8, 6, 2.5, '#d6dadd'), // can
    E(16, 8, 3.6, 1.2, '#8f959a'), // opening
    R(10, 24, 12, 3, '#17803a'), R(10, 11, 12, 1.5, '#17803a'),
    P([17.5, 12, 12.5, 19.5, 16, 19.5, 14, 26, 20.5, 17, 17, 17, 19.5, 12], '#f6e21d'), // bolt
    R(11.5, 12, 2, 12, '#7be28f'), // glint
  ],
  gummies: [
    RR(8, 9, 16, 20, 4, '#b9d9e3'), R(8, 9, 16, 4, '#d9eef4'), // jar
    RR(7, 4, 18, 6, 2, '#d46ad4'), R(7, 8, 18, 2, '#a846a8'), // lid
    C(13, 24, 2.6, '#e84a5f'), C(19, 22, 2.6, '#47d46a'), C(15.5, 27, 2.2, '#ffd23d'),
    C(20.5, 26.5, 2.2, '#b45ad4'), C(12.5, 18.5, 2.4, '#ff9a3c'), C(18, 17.5, 2.4, '#4aa3df'),
    R(10, 11, 2, 10, '#eefafd'), // glint
  ],
  painkillers: [
    RR(8, 10, 16, 20, 3, '#e08a2b'), R(8, 10, 16, 3, '#f0a84e'), // bottle
    RR(7, 4, 18, 7, 2, '#f4f4f4'), R(7, 9, 18, 2, '#c9ccd0'), // cap
    R(8, 16, 16, 9, '#f6f6f6'), // label
    RR(11, 18.5, 10, 4, 2, '#4a90e2'), RR(11, 18.5, 5, 4, 2, '#d63a33'), // capsule
    R(10, 11, 2, 18, '#f7b86c'), // glint
  ],
  chocolate: [
    RR(5, 7, 22, 21, 2, '#6a3b1f'), R(5, 7, 22, 3, '#8a5530'), // bar
    R(10.5, 7, 1, 11, '#4a2711'), R(16.5, 7, 1, 11, '#4a2711'), R(22, 7, 1, 11, '#4a2711'), R(5, 12.5, 22, 1, '#4a2711'), // squares
    R(5, 18, 22, 10, '#c0392b'), R(5, 18, 22, 1.5, '#e45a45'), // wrapper
    R(5, 22, 22, 2, '#e8c34a'), P([5, 18, 9, 18, 5, 21], '#6a3b1f'), // gold band and torn corner
  ],
  mre: [
    RR(5, 6, 22, 23, 2, '#7d8c4d'), R(5, 6, 22, 4, '#5b6a36'), R(5, 25, 22, 4, '#5b6a36'), // pouch and seals
    P([5, 10, 7, 12, 9, 10, 11, 12, 13, 10, 15, 12, 17, 10, 19, 12, 21, 10, 23, 12, 25, 10, 27, 12, 27, 10], '#5b6a36'), // crimped edge
    R(8, 14, 16, 10, '#dcd5b3'), R(8, 14, 16, 2.5, '#a83a2a'), // label
    R(10, 18, 12, 1.5, '#6f6a55'), R(10, 21, 8, 1.5, '#6f6a55'),
  ],
  'ammo-pistol': [
    R(9, 6, 4, 11, '#dba93a'), R(14, 6, 4, 11, '#dba93a'), R(19, 6, 4, 11, '#dba93a'), // brass
    R(9, 4, 4, 3, '#b8662b'), R(14, 4, 4, 3, '#b8662b'), R(19, 4, 4, 3, '#b8662b'), // copper tips
    RR(4, 15, 24, 14, 2, '#b8933f'), R(4, 15, 24, 3, '#d1ab52'), // box
    R(7, 20, 18, 6, '#f2ecd8'), R(9, 22, 14, 1.5, '#6b6040'), R(9, 24.5, 9, 1, '#6b6040'),
  ],
  'ammo-shell': [
    RR(5, 6, 7, 21, 1, '#c0392b'), R(5, 22, 7, 5, '#d8a53a'), R(5, 6, 7, 2, '#8f2b20'), // left shell
    RR(13, 4, 7, 23, 1, '#c0392b'), R(13, 22, 7, 5, '#d8a53a'), R(13, 4, 7, 2, '#8f2b20'), // middle
    RR(21, 6, 7, 21, 1, '#d8662b'), R(21, 22, 7, 5, '#d8a53a'), R(21, 6, 7, 2, '#9a431a'), // right
    R(6, 9, 1.5, 11, '#e8786a'), R(14, 7, 1.5, 12, '#e8786a'), R(22, 9, 1.5, 11, '#f0925a'), // glints
    R(5, 20, 7, 1, '#7a241a'), R(13, 20, 7, 1, '#7a241a'), R(21, 20, 7, 1, '#7a241a'),
  ],
  'ammo-rifle': [
    P([8, 12, 8, 7, 10, 3, 12, 7, 12, 12], '#c58a4a'), P([14, 12, 14, 7, 16, 3, 18, 7, 18, 12], '#c58a4a'), P([20, 12, 20, 7, 22, 3, 24, 7, 24, 12], '#c58a4a'), // bullets
    R(8, 12, 4, 15, '#d9aa3b'), R(14, 12, 4, 15, '#d9aa3b'), R(20, 12, 4, 15, '#d9aa3b'), // cases
    R(8, 12, 4, 2, '#b6892c'), R(14, 12, 4, 2, '#b6892c'), R(20, 12, 4, 2, '#b6892c'), // case necks
    R(6, 22, 20, 3, '#6c7279'), R(6, 22, 20, 1, '#9aa1a8'), // stripper clip
    R(9, 15, 1, 8, '#f1d37b'), R(15, 15, 1, 8, '#f1d37b'), R(21, 15, 1, 8, '#f1d37b'),
  ],
}

// ---------------------------------------------------------------------------------------------
// Weapons: the same boxes as the 3D model (weapons.js), seen from the side and turned so that guns
// point up and to the right and blades go diagonally. That fills the square far better than the long
// thin side view does.
// ---------------------------------------------------------------------------------------------
const TURN = { gun: 18, melee: 48 }
// Long guns are turned further so they fill more of the square; a pistol is short and stays flatter.
const TURN_BY_ID = { pistol: 8, revolver: 12, smg: 24, shotgun: 33, rifle: 35 }

// Most gun parts are near black, which disappears on the dark slot. Lift every dark colour toward a
// steel grey so the shape and the outline both read.
function lift(hex) {
  const n = parseInt(hex.slice(1), 16)
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const lum = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]
  if (lum > 95) return hex
  const t = 0.55 * (1 - lum / 95)
  const mix = rgb.map((v, i) => Math.round(v + ([150, 158, 168][i] - v) * t))
  return `rgb(${mix[0]},${mix[1]},${mix[2]})`
}

function weaponShapes(id, type) {
  const spec = WEAPONS[id]
  const angle = ((TURN_BY_ID[id] ?? TURN[type]) * Math.PI) / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  // A part, as a rectangle in side view: x = along the barrel (-y of the model), v = up (z).
  const rects = spec.parts.map(([, y, z, , sy, sz, colour]) => ({ x0: -y - sy / 2, x1: -y + sy / 2, v0: z - sz / 2, v1: z + sz / 2, colour }))
  const turn = (x, v) => [x * cos - v * sin, x * sin + v * cos]
  let minX = Infinity, maxX = -Infinity, minV = Infinity, maxV = -Infinity
  for (const r of rects) for (const [x, v] of [[r.x0, r.v0], [r.x1, r.v0], [r.x1, r.v1], [r.x0, r.v1]]) {
    const [tx, tv] = turn(x, v)
    minX = Math.min(minX, tx); maxX = Math.max(maxX, tx); minV = Math.min(minV, tv); maxV = Math.max(maxV, tv)
  }
  const k = Math.min(27 / (maxX - minX), 27 / (maxV - minV))
  const cx = (minX + maxX) / 2, cv = (minV + maxV) / 2
  // Give very thin parts at least about 1.6 pixels so a blade or a barrel never vanishes.
  const minThick = 1.6 / k
  return rects.map(({ x0, x1, v0, v1, colour }) => {
    let a0 = x0, a1 = x1, b0 = v0, b1 = v1
    if (a1 - a0 < minThick) { const m = (a0 + a1) / 2; a0 = m - minThick / 2; a1 = m + minThick / 2 }
    if (b1 - b0 < minThick) { const m = (b0 + b1) / 2; b0 = m - minThick / 2; b1 = m + minThick / 2 }
    const points = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].flatMap(([x, v]) => {
      const [tx, tv] = turn(x, v)
      return [GRID / 2 + (tx - cx) * k, GRID / 2 - (tv - cv) * k]
    })
    return P(points, lift(colour))
  })
}

// ---------------------------------------------------------------------------------------------
// Rendering.
// ---------------------------------------------------------------------------------------------
const lighten = (rgb, f) => rgb.map((v) => Math.min(255, Math.round(v * f + (f > 1 ? 14 : 0))))

function render(shapes) {
  const big = document.createElement('canvas')
  big.width = big.height = GRID * SCALE
  const bigContext = big.getContext('2d')
  bigContext.scale(SCALE, SCALE)
  paint(bigContext, shapes)
  const data = bigContext.getImageData(0, 0, big.width, big.height).data

  // Sample the middle of every cell with a hard alpha edge.
  const colour = new Array(GRID * GRID).fill(null)
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const i = ((y * SCALE + SCALE / 2) * big.width + x * SCALE + SCALE / 2) * 4
    if (data[i + 3] >= 128) colour[y * GRID + x] = [data[i], data[i + 1], data[i + 2]]
  }
  const solid = (x, y) => x >= 0 && y >= 0 && x < GRID && y < GRID && colour[y * GRID + x] !== null

  const out = document.createElement('canvas')
  out.width = out.height = GRID
  const context = out.getContext('2d')
  const image = context.createImageData(GRID, GRID)
  const put = (x, y, rgb) => { const o = (y * GRID + x) * 4; image.data[o] = rgb[0]; image.data[o + 1] = rgb[1]; image.data[o + 2] = rgb[2]; image.data[o + 3] = 255 }
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const rgb = colour[y * GRID + x]
    if (rgb) {
      // Top edges catch the light, bottom edges are in shade.
      if (!solid(x, y - 1)) put(x, y, lighten(rgb, 1.22))
      else if (!solid(x, y + 1)) put(x, y, lighten(rgb, 0.74))
      else put(x, y, rgb)
    } else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
      put(x, y, OUTLINE)
    }
  }
  context.putImageData(image, 0, 0)
  return out.toDataURL()
}

const cache = new Map()

// A data URL (32x32 pixels, meant to be shown with image-rendering: pixelated) for an item id, or null
// when there is no icon for it.
export function itemIcon(id, type = null) {
  if (cache.has(id)) return cache.get(id)
  let shapes = SHAPES[id]
  if (!shapes && WEAPONS[id]) shapes = weaponShapes(id, type ?? (WEAPONS[id].hold ? 'melee' : 'gun'))
  const url = shapes ? render(shapes) : null
  cache.set(id, url)
  return url
}

export const ICON_IDS = [...Object.keys(SHAPES), ...Object.keys(WEAPONS)]
