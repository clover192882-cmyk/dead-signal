// Generates the 16x16 pixel-art block textures into public/textures/.
//
// Usage: node dev/make-textures.mjs
//
// Output is deterministic (seeded), so re-running gives identical files.
// Face naming follows docs/structure.md: <block>.png, or <block>-top/-side/-bottom.png.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 16
const root = resolve(fileURLToPath(import.meta.url), '../..')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function encodePng(pixels, width = SIZE, height = SIZE) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixels[y * width + x]
      raw.set([r, g, b, a], y * (width * 4 + 1) + 1 + x * 4)
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const pick = (palette, random) => palette[Math.floor(random() * palette.length)]

// Charred, post-apocalyptic wood.
const BARK = [[58, 42, 30], [70, 51, 36], [49, 35, 25], [82, 60, 42]]
const RING = [[120, 92, 62], [105, 79, 54], [134, 104, 72], [92, 68, 46]]
const LEAF = [[62, 84, 44], [75, 99, 52], [50, 68, 36], [88, 112, 60]]

function logSide() {
  const random = rng(11)
  const columnTone = Array.from({ length: SIZE }, () => random())
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    // Vertical streaks, each column leaning toward one shade.
    const bias = columnTone[x] * 0.7 + random() * 0.3
    return BARK[Math.min(BARK.length - 1, Math.floor(bias * BARK.length))]
  })
}

function logTop() {
  const random = rng(23)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = (i % SIZE) - 7.5
    const y = Math.floor(i / SIZE) - 7.5
    const d = Math.max(Math.abs(x), Math.abs(y)) // square rings
    if (d > 6.5) return pick(BARK, random) // bark border
    return RING[(Math.floor(d) + (random() < 0.15 ? 1 : 0)) % RING.length]
  })
}

function leaves() {
  const random = rng(37)
  return Array.from({ length: SIZE * SIZE }, () => {
    if (random() < 0.12) return [0, 0, 0, 0] // gaps, so leaf blocks look fluffy
    return pick(LEAF, random)
  })
}

// Dry, dead-looking ground.
const DIRT = [[88, 68, 50], [76, 58, 42], [100, 78, 57], [68, 51, 37]]
const GRASS = [[96, 110, 58], [84, 98, 50], [108, 122, 66], [74, 88, 44]]

function dirt(seed) {
  const random = rng(seed)
  return Array.from({ length: SIZE * SIZE }, () => pick(DIRT, random))
}

function grassTop() {
  const random = rng(53)
  return Array.from({ length: SIZE * SIZE }, () => pick(GRASS, random))
}

function grassSide() {
  const random = rng(61)
  const base = dirt(61)
  return base.map((pixel, i) => {
    const y = Math.floor(i / SIZE)
    // Grass fringe on the top 3-4 rows, ragged edge.
    const depth = 3 + (random() < 0.4 ? 1 : 0)
    return y < depth ? pick(GRASS, random) : pixel
  })
}

const STONE = [[122, 124, 122], [110, 112, 110], [134, 136, 134], [98, 100, 98]]

function stone() {
  const random = rng(83)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    // A few darker cracks, so it reads as stone and not as plain gray.
    if ((x + y * 3) % 11 === 0 && random() < 0.7) return STONE[3]
    return pick(STONE.slice(0, 3), random)
  })
}

const SAND = [[190, 172, 124], [180, 162, 116], [200, 183, 135], [170, 152, 108]]

function sand() {
  const random = rng(97)
  return Array.from({ length: SIZE * SIZE }, () => pick(SAND, random))
}

const ASPHALT = [[54, 57, 56], [62, 65, 64], [48, 51, 50], [70, 72, 70]]

function roadTop() {
  const random = rng(111)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if ((x * 7 + y * 11) % 29 === 0) return [38, 41, 40]
    if ((x * 5 + y * 3) % 37 === 0) return [82, 83, 78]
    return pick(ASPHALT, random)
  })
}

function roadSide() {
  const random = rng(113)
  return Array.from({ length: SIZE * SIZE }, () => pick(ASPHALT.slice(1), random))
}

const CHEST_WOOD = [[111, 73, 42], [129, 86, 49], [96, 61, 36], [143, 96, 54]]
const CHEST_DARK = [55, 39, 29]
const CHEST_IRON = [71, 78, 77]
const CHEST_IRON_LIGHT = [112, 119, 114]
const CHEST_GOLD = [198, 151, 54]

function chestTop() {
  const random = rng(127)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x === 0 || y === 0 || x === 15 || y === 15) return CHEST_DARK
    if (x === 4 || x === 11) return CHEST_IRON
    if (x === 5 || x === 10) return CHEST_IRON_LIGHT
    if (y === 5 || y === 10) return CHEST_DARK
    return pick(CHEST_WOOD, random)
  })
}

function chestSide() {
  const random = rng(131)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x === 0 || x === 15 || y === 0 || y === 15) return CHEST_DARK
    if (y === 3 || y === 4 || y === 11 || y === 12) return (x + y) % 3 === 0 ? CHEST_IRON_LIGHT : CHEST_IRON
    if (x === 5 || x === 10) return CHEST_DARK
    if ((x === 7 || x === 8) && y >= 6 && y <= 9) return CHEST_GOLD
    if ((x === 6 || x === 9) && (y === 6 || y === 9)) return CHEST_IRON_LIGHT
    return pick(CHEST_WOOD, random)
  })
}

function chestBottom() {
  const random = rng(137)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x === 0 || x === 15 || y === 0 || y === 15) return CHEST_DARK
    if (y === 5 || y === 10) return CHEST_DARK
    return pick(CHEST_WOOD.slice(0, 3), random)
  })
}

const CONCRETE_PALETTE = [[112, 112, 104], [126, 124, 115], [96, 98, 94], [139, 135, 123]]
function concrete() {
  const random = rng(149)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    if ((x + y * 3) % 17 === 0 || (x * 5 + y) % 31 === 0) return [67, 69, 66]
    return pick(CONCRETE_PALETTE, random)
  })
}
function planks(seed, palette) {
  const random = rng(seed)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    const row = Math.floor(y / 4)
    if (y % 4 === 0) return [55, 43, 32]
    if (x === (row * 7 + 3) % SIZE && y % 4 === 2) return [48, 39, 31]
    return pick(palette, random)
  })
}
const WOOD_PALETTE = [[91, 66, 45], [108, 77, 51], [76, 57, 42], [124, 88, 57]]
const ROOF_PALETTE = [[57, 64, 64], [68, 73, 71], [45, 52, 52], [83, 82, 73]]
function roof(seed) {
  const random = rng(seed)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    if (y % 4 === 0) return [37, 42, 42]
    if (x === 3 || x === 12) return [89, 79, 65]
    return pick(ROOF_PALETTE, random)
  })
}
function glass() {
  const random = rng(151)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    if (x === 0 || x === 15 || y === 0 || y === 15) return [114, 128, 122, 255]
    if ((x + y) % 7 === 0) return [174, 182, 164, 185]
    return random() < .34 ? [72, 105, 108, 90] : [108, 139, 137, 150]
  })
}
function boards() {
  const result = planks(157, [[78, 57, 39], [104, 75, 48], [66, 51, 39], [119, 82, 48]])
  for (let y = 2; y < SIZE; y += 5) for (let x = 0; x < SIZE; x++) if (Math.abs(x - y) < 2) result[y * SIZE + x] = [47, 42, 35]
  return result
}
function floorPlanks() { return planks(163, [[104, 82, 58], [117, 92, 63], [87, 69, 51], [130, 100, 66]]) }
function sign() {
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    if (x < 2 || x > 13 || y < 2 || y > 13) return [55, 39, 29]
    if (y === 7 || y === 8) return [197, 178, 132]
    return [87, 65, 46]
  })
}

// Murky, polluted water to suit the apocalyptic setting.
const WATER = [[52, 92, 104], [46, 84, 96], [60, 102, 114], [40, 76, 88]]
const WATER_HIGHLIGHT = [96, 138, 148]

// Still water: soft blotches with a few light flecks. Used for the top and bottom faces.
function waterStill() {
  const random = rng(101)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (random() < 0.05) return WATER_HIGHLIGHT
    // Larger 4x4 patches of slightly different tone, so it is not plain noise.
    const patch = (Math.floor(x / 4) + Math.floor(y / 4) * 3) % WATER.length
    return random() < 0.7 ? WATER[patch] : pick(WATER, random)
  })
}

// Flowing water: the same colours stretched into vertical streaks. Used for the side faces.
function waterFlow() {
  const random = rng(103)
  const columnTone = Array.from({ length: SIZE }, () => Math.floor(random() * WATER.length))
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (random() < 0.06) return WATER_HIGHLIGHT
    // Each column keeps its tone for runs of 3 to 6 pixels, then changes: streaks running down.
    const run = Math.floor((y + columnTone[x] * 5) / (3 + (columnTone[x] % 4)))
    return WATER[(columnTone[x] + run) % WATER.length]
  })
}

const BLADE = [[104, 124, 62], [90, 110, 52], [118, 138, 72], [76, 94, 44]]
const CLEAR = [0, 0, 0, 0]

// A plant is drawn on two crossing quads, so the texture is mostly see-through.
// Each blade is a column of pixels that starts at the bottom and reaches a chosen height.
function plant(seed, bladeHeights) {
  const random = rng(seed)
  const pixels = Array.from({ length: SIZE * SIZE }, () => CLEAR)
  for (const [x, height] of bladeHeights) {
    for (let k = 0; k < height; k++) {
      const y = SIZE - 1 - k
      // Slightly lighter toward the tip.
      const tone = k > height * 0.6 ? 2 : pick(BLADE, random) === BLADE[3] ? 3 : (x + k) % 2
      pixels[y * SIZE + x] = BLADE[tone]
    }
  }
  return pixels
}

// Short grass: low tufts about a third of a block high.
function shortGrass() {
  return plant(107, [[2, 4], [3, 6], [4, 5], [6, 7], [7, 5], [8, 6], [9, 4], [11, 6], [12, 7], [13, 5]])
}

// Tall grass: long blades reaching most of the way up the block.
function tallGrass() {
  return plant(109, [[1, 9], [2, 12], [3, 10], [5, 14], [6, 11], [7, 15], [8, 12], [10, 13], [11, 10], [12, 14], [13, 11], [14, 8]])
}

// ---- Apocalyptic city: street furniture, damage and interior props.

const WALK = [[116, 118, 112], [106, 108, 103], [124, 125, 118], [98, 100, 96]]

// Pavement slabs: joints every 8 pixels, hairline cracks, and moss creeping in.
function sidewalk() {
  const random = rng(201)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x % 8 === 0 || y % 8 === 0) return [70, 72, 68]
    if ((x * 3 + y * 5) % 41 === 0) return [57, 60, 56]
    if (random() < 0.04) return [72, 86, 52]
    return pick(WALK, random)
  })
}

const PAINT = [[170, 150, 70], [155, 135, 62], [182, 162, 78]]

// Asphalt with a faded yellow centre-line dash.
function roadLine() {
  const random = rng(203)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x >= 4 && x <= 11 && y >= 4 && y <= 11 && random() < 0.8) return pick(PAINT, random)
    return pick(ASPHALT, random)
  })
}

// Asphalt split by two cracks that wander across the block, with a lighter patched stripe.
function roadCracked() {
  const random = rng(205)
  const pixels = Array.from({ length: SIZE * SIZE }, () => pick(ASPHALT, random))
  for (const start of [3, 11]) {
    let x = start
    for (let y = 0; y < SIZE; y++) {
      pixels[y * SIZE + x] = [26, 28, 27]
      if (random() < 0.4 && x + 1 < SIZE) pixels[y * SIZE + x + 1] = [34, 36, 35]
      x = Math.max(0, Math.min(SIZE - 1, x + Math.floor(random() * 3) - 1))
    }
  }
  for (let x = 0; x < SIZE; x++) if (random() < 0.7) pixels[13 * SIZE + x] = [78, 80, 76]
  return pixels
}

const RUBBLE = [[96, 92, 86], [78, 74, 70], [112, 106, 98], [64, 60, 58], [126, 82, 62]]

// Broken concrete and brick, in chunks three pixels wide with dark gaps between them.
function rubble() {
  const random = rng(207)
  const chunkColour = new Map()
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    const key = `${Math.floor(x / 3)},${Math.floor(y / 3)}`
    if (!chunkColour.has(key)) chunkColour.set(key, pick(RUBBLE, random))
    if (random() < 0.12) return [38, 36, 34]
    const [r, g, b] = chunkColour.get(key)
    const shade = Math.floor(random() * 11) - 5
    return [r + shade, g + shade, b + shade]
  })
}

// A wooden crate: dark frame, horizontal slats and a diagonal brace.
function crate() {
  const random = rng(209)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x < 2 || y < 2 || x > 13 || y > 13) return [60, 42, 28]
    if (x === y || x + y === 15) return [72, 52, 34]
    if (y % 4 === 0) return [70, 50, 34]
    return pick([[118, 84, 52], [130, 94, 58], [106, 76, 48]], random)
  })
}

const BOOKS = [[120, 60, 50], [70, 90, 110], [110, 100, 60], [80, 70, 90], [60, 100, 80], [140, 120, 90]]

// A bookshelf front: dark frame, shelves every five pixels, a few books and many gaps.
function shelfSide() {
  const random = rng(211)
  const spine = Array.from({ length: SIZE }, () => pick(BOOKS, random))
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x === 0 || x === 15 || y === 0 || y === 15 || y % 5 === 0) return [52, 38, 28]
    if (random() < 0.3) return [34, 26, 22]
    return spine[(x + Math.floor(y / 5) * 5) % SIZE]
  })
}

// A stained, sagging mattress.
function mattress() {
  const random = rng(213)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x % 8 === 0 || y % 8 === 0) return [112, 104, 90]
    if (((x - 5) ** 2 + (y - 9) ** 2) < 7 && random() < 0.9) return [96, 60, 48]
    if (((x - 12) ** 2 + (y - 4) ** 2) < 5) return [120, 106, 80]
    return pick([[168, 158, 138], [150, 142, 126], [184, 172, 150], [132, 124, 110]], random)
  })
}

// Spray-painted tags over a dirty wall.
function graffiti() {
  const random = rng(215)
  const pixels = Array.from({ length: SIZE * SIZE }, () => pick([[92, 90, 84], [80, 78, 74], [104, 100, 92]], random))
  for (const colour of [[190, 62, 122], [60, 172, 168], [214, 190, 70]]) {
    let x = Math.floor(random() * 10) + 3
    let y = Math.floor(random() * 10) + 3
    for (let step = 0; step < 14; step++) {
      pixels[y * SIZE + x] = colour
      if (random() < 0.5) x += random() < 0.5 ? 1 : -1
      else y += random() < 0.5 ? 1 : -1
      x = Math.max(1, Math.min(SIZE - 2, x))
      y = Math.max(1, Math.min(SIZE - 2, y))
    }
  }
  return pixels
}

// A rusting lamp-post pole.
function lampPost() {
  const random = rng(217)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    if (x === 0 || x === 15) return [34, 36, 36]
    if (random() < 0.12) return [112, 66, 42]
    return pick([[70, 74, 72], [62, 66, 64], [80, 84, 80]], random)
  })
}

// A dead street-lamp head: pale cracked glass in a dark frame.
function lampHead() {
  const random = rng(219)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (x < 2 || x > 13 || y < 2 || y > 13) return [44, 46, 46]
    if ((x + y) % 7 === 0) return [120, 112, 84]
    return pick([[196, 186, 140], [210, 198, 150], [176, 166, 122]], random)
  })
}

// A green steel dumpster, rusted along the ribs.
function dumpster() {
  const random = rng(221)
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    if (y < 2 || y > 13) return [36, 48, 42]
    if (x % 4 === 0) return [40, 58, 48]
    if (random() < 0.1) return [118, 68, 40]
    return pick([[52, 82, 64], [44, 70, 56], [62, 92, 72]], random)
  })
}

const textures = {
  'public/textures/block/sidewalk.png': sidewalk(),
  'public/textures/block/road-line.png': roadLine(),
  'public/textures/block/road-cracked.png': roadCracked(),
  'public/textures/block/rubble.png': rubble(),
  'public/textures/block/crate.png': crate(),
  'public/textures/block/shelf-side.png': shelfSide(),
  'public/textures/block/shelf-top.png': floorPlanks(),
  'public/textures/block/mattress.png': mattress(),
  'public/textures/block/graffiti.png': graffiti(),
  'public/textures/block/lamp-post.png': lampPost(),
  'public/textures/block/lamp-head.png': lampHead(),
  'public/textures/block/dumpster.png': dumpster(),
  'public/textures/block/sand.png': sand(),
  'public/textures/block/road-top.png': roadTop(),
  'public/textures/block/road-side.png': roadSide(),
  'public/textures/block/road-bottom.png': roadSide(),
  'public/textures/block/chest-top.png': chestTop(),
  'public/textures/block/chest-side.png': chestSide(),
  'public/textures/block/chest-bottom.png': chestBottom(),
  'public/textures/block/concrete.png': concrete(),
  'public/textures/block/planks-top.png': floorPlanks(),
  'public/textures/block/planks-side.png': planks(153, WOOD_PALETTE),
  'public/textures/block/roof-top.png': roof(167),
  'public/textures/block/roof-side.png': roof(173),
  'public/textures/block/glass.png': glass(),
  'public/textures/block/boards.png': boards(),
  'public/textures/block/floor-top.png': floorPlanks(),
  'public/textures/block/floor-side.png': planks(179, WOOD_PALETTE),
  'public/textures/block/sign.png': sign(),
  'public/textures/block/water-still.png': waterStill(),
  'public/textures/block/water-flow.png': waterFlow(),
  'public/textures/block/short-grass.png': shortGrass(),
  'public/textures/block/tall-grass.png': tallGrass(),
  'public/textures/block/stone.png': stone(),
  'public/textures/block/dirt.png': dirt(47),
  'public/textures/block/grass-top.png': grassTop(),
  'public/textures/block/grass-side.png': grassSide(),
  'public/textures/block/grass-bottom.png': dirt(47),
  'public/textures/block/log-side.png': logSide(),
  'public/textures/block/log-top.png': logTop(),
  'public/textures/block/log-bottom.png': logTop(),
  'public/textures/block/leaves.png': leaves(),
}

function write(path, pixels, width, height) {
  const file = resolve(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, encodePng(pixels, width, height))
  console.log(`wrote ${path}`)
}

for (const [path, pixels] of Object.entries(textures)) write(path, pixels)

// Default player skin, classic Minecraft layout (64x32). Each body part is a box
// unfolded into six regions; left arm and leg reuse the right ones, mirrored.
const SKIN_W = 64
const SKIN_H = 32

const SKIN_TONE = [214, 170, 130]
const HAIR = [58, 40, 28]
const MOUTH = [150, 95, 80]
const WHITE = [235, 235, 235]
const IRIS = [60, 70, 110]
const JACKET = [88, 92, 84]
const JACKET_DARK = [66, 70, 62]
const BELT = [50, 42, 34]
const PANTS = [60, 62, 70]
const BOOTS = [40, 34, 30]

function paintSkin() {
  const random = rng(71)
  const skin = Array.from({ length: SKIN_W * SKIN_H }, () => [0, 0, 0, 0])
  const jitter = ([r, g, b], amount = 5) => {
    const d = Math.round((random() - 0.5) * 2 * amount)
    return [r + d, g + d, b + d]
  }
  const fill = (x, y, w, h, color, amount) => {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) skin[(y + j) * SKIN_W + x + i] = [...(amount === 0 ? color : jitter(color, amount)), 255]
    }
  }

  // Head, origin (0, 0): top, bottom, right, front, left, back.
  fill(8, 0, 8, 8, HAIR)
  fill(16, 0, 8, 8, SKIN_TONE)
  for (const x of [0, 16]) {
    fill(x, 8, 8, 8, SKIN_TONE)
    fill(x, 8, 8, 3, HAIR)
  }
  fill(0, 8, 3, 8, HAIR) // back of the head, seen from the right side
  fill(21, 8, 3, 8, HAIR) // and from the left side
  fill(24, 8, 8, 8, HAIR)
  fill(8, 8, 8, 8, SKIN_TONE)
  fill(8, 8, 8, 2, HAIR)
  fill(8, 10, 1, 1, HAIR, 0)
  fill(15, 10, 1, 1, HAIR, 0)
  fill(9, 12, 1, 1, WHITE, 0)
  fill(10, 12, 1, 1, IRIS, 0)
  fill(13, 12, 1, 1, IRIS, 0)
  fill(14, 12, 1, 1, WHITE, 0)
  fill(11, 14, 2, 1, MOUTH, 0)

  // Body, origin (16, 16): jacket with a zipper, collar and belt.
  fill(20, 16, 8, 4, JACKET)
  fill(28, 16, 8, 4, JACKET_DARK)
  for (const [x, w] of [[16, 4], [20, 8], [28, 4], [32, 8]]) {
    fill(x, 20, w, 12, JACKET)
    fill(x, 29, w, 1, BELT, 0)
  }
  fill(20, 20, 8, 1, JACKET_DARK, 0)
  fill(23, 21, 2, 11, JACKET_DARK, 0)

  // Right arm, origin (40, 16): sleeve with a cuff, bare hand.
  fill(44, 16, 4, 4, JACKET)
  fill(48, 16, 4, 4, SKIN_TONE)
  for (const x of [40, 44, 48, 52]) {
    fill(x, 20, 4, 12, JACKET)
    fill(x, 27, 4, 1, JACKET_DARK, 0)
    fill(x, 28, 4, 4, SKIN_TONE)
  }

  // Right leg, origin (0, 16): trousers and boots.
  fill(4, 16, 4, 4, PANTS)
  fill(8, 16, 4, 4, BOOTS)
  for (const x of [0, 4, 8, 12]) {
    fill(x, 20, 4, 12, PANTS)
    fill(x, 29, 4, 3, BOOTS)
  }

  return skin
}

write('public/textures/character/default-skin.png', paintSkin(), SKIN_W, SKIN_H)
