// Create configurable voxel-building textures from dev/building-textures.json.
// Run: node dev/make-building-textures.mjs [optional-config.json]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const configPath = resolve(root, process.argv[2] ?? 'dev/building-textures.json')
const config = JSON.parse(readFileSync(configPath, 'utf8'))
const { size = 16 } = config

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
const pick = (palette, random) => palette[Math.floor(random() * palette.length)]

function makeTexture(spec) {
  const random = rng(config.seed + (spec.seedOffset ?? 0))
  return Array.from({ length: size * size }, (_, i) => {
    const x = i % size, y = Math.floor(i / size)
    const color = pick(spec.palette, random)
    if (spec.kind === 'sign') {
      if (x === 0 || x === size - 1 || y === 0 || y === size - 1) return spec.border
      if (spec.symbol === 'cross' && ((x >= 7 && x <= 8 && y >= 4 && y <= 11) || (y >= 7 && y <= 8 && x >= 4 && x <= 11))) return spec.iconColor
      if (spec.symbol === 'book' && x >= 4 && x <= 11 && y >= 5 && y <= 11 && (x === 4 || x === 11 || y === 5 || y === 11 || x === 7 || x === 8)) return spec.iconColor
    }
    if (spec.kind === 'sign' && spec.symbol === 'fuel' && x >= 5 && x <= 10 && y >= 3 && y <= 12) {
      if (x === 5 || x === 10 || y === 3 || y === 12 || (y >= 5 && y <= 6 && x >= 6 && x <= 9)) return spec.iconColor
    }
    if (spec.kind === 'masonry') {
      const row = Math.floor(y / spec.rowHeight)
      if (y % spec.rowHeight === 0 || (x + row * Math.floor(size / 2)) % size === 0) return spec.mortar
    }
    if (spec.kind === 'corrugated' && x % spec.ribEvery === 0) return spec.rib
    if (spec.kind === 'rollup') {
      if (x === 0 || x === size - 1) return spec.frame
      if (y % 3 === 0) return spec.seam
    }
    if (spec.kind === 'fieldLine' && (x === Math.floor(size / 2) || y === Math.floor(size / 2))) return spec.paint
    if (spec.kind === 'planks') {
      if (y % spec.rowHeight === 0) return spec.seam
      const knotX = (Math.floor(y / spec.rowHeight) * 7 + 3) % size
      if (x === knotX && y % spec.rowHeight === 2) return spec.seam
    }
    if (spec.kind === 'panels' && (x % spec.panelEvery === 0 || y % spec.panelEvery === 0)) return spec.seam
    if (spec.kind === 'tiles') {
      const row = Math.floor(y / spec.tileHeight)
      if (y % spec.tileHeight === 0 || (x + row * Math.floor(spec.tileWidth / 2)) % spec.tileWidth === 0) return spec.seam
    }
    if (spec.kind === 'endgrain') {
      const edge = Math.max(Math.abs(x - (size - 1) / 2), Math.abs(y - (size - 1) / 2))
      if (edge >= size / 2 - 2) return spec.bark
      if (Math.floor(edge) % 2 === 0) return pick(spec.palette, random)
    }
    if (spec.kind === 'stained') {
      // Leaded panes: a lattice with a pointed arch light in the middle.
      if (x % 4 === 0 || y % 4 === 0) return spec.lead
      return spec.colors[(Math.floor(x / 4) + Math.floor(y / 4) * 2) % spec.colors.length]
    }
    if (spec.kind === 'awning') {
      // Vertical stripes with a scalloped lower edge.
      const stripe = Math.floor(x / spec.stripe) % 2 === 0
      if (y >= size - 3 && (x % spec.stripe === 0 ? y >= size - 2 : false)) return spec.edge
      return stripe ? spec.a : spec.b
    }
    if (spec.kind === 'paving') {
      // Square flags with worn joints.
      if (x % spec.flag === 0 || y % spec.flag === 0) return spec.joint
      return color
    }
    if (spec.kind === 'sign' && spec.symbol === 'fuel' && false) return color
    if (spec.kind === 'stucco' && random() < spec.crackChance) return spec.crackColor
    return color
  })
}

function png(pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) raw.set([...pixels[y * size + x], 255], y * (size * 4 + 1) + 1 + x * 4)
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

for (const texture of config.textures) {
  const relative = `public/textures/block/${texture.name}.png`
  const target = resolve(root, relative)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, png(makeTexture(texture)))
  console.log(`wrote ${relative}`)
}
