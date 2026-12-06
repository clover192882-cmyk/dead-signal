// Generate low-poly GLB car variants from dev/car-models.json.
// Run: node dev/generate-cars.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const config = JSON.parse(readFileSync(resolve(root, 'dev/car-models.json'), 'utf8'))
const outputDir = resolve(root, 'public/models/vehicles')
mkdirSync(outputDir, { recursive: true })

const hexColor = (value) => {
  const hex = value.replace('#', '')
  return [0, 2, 4].map((i) => {
    const srgb = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
}
const toBytes = (values) => Buffer.from(new Float32Array(values).buffer)
const align4 = (buffer) => Buffer.concat([buffer, Buffer.alloc((4 - buffer.length % 4) % 4)])

function geometryFor(variant, variantIndex) {
  const positions = [], normals = [], colors = [], indices = []
  const paint = hexColor(variant.paint)
  const trim = hexColor(variant.trim)
  const hub = hexColor(variant.hub)
  const glass = [0.19, 0.30, 0.32]
  const rubber = [0.105, 0.11, 0.105]
  const steel = [0.43, 0.45, 0.43]
  const headlamp = [0.92, 0.82, 0.57]
  const tailLamp = [0.58, 0.15, 0.12]
  const addFace = (corners, normal, color) => {
    const base = positions.length / 3
    for (const p of corners) {
      positions.push(...p)
      normals.push(...normal)
      colors.push(...color)
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const addBox = (x, y, z, w, h, d, color, tiltX = 0) => {
    const a = w / 2, b = h / 2, c = d / 2
    const rotate = ([px, py, pz]) => [x + px, y + py * Math.cos(tiltX) - pz * Math.sin(tiltX), z + py * Math.sin(tiltX) + pz * Math.cos(tiltX)]
    const faces = [
      [[[-a, -b, c], [a, -b, c], [a, b, c], [-a, b, c]], [0, 0, 1]],
      [[[a, -b, -c], [-a, -b, -c], [-a, b, -c], [a, b, -c]], [0, 0, -1]],
      [[[-a, -b, -c], [-a, -b, c], [-a, b, c], [-a, b, -c]], [-1, 0, 0]],
      [[[a, -b, c], [a, -b, -c], [a, b, -c], [a, b, c]], [1, 0, 0]],
      [[[-a, b, c], [a, b, c], [a, b, -c], [-a, b, -c]], [0, 1, 0]],
      [[[-a, -b, -c], [a, -b, -c], [a, -b, c], [-a, -b, c]], [0, -1, 0]],
    ]
    for (const [points, normal] of faces) {
      const transformedNormal = [normal[0], normal[1] * Math.cos(tiltX) - normal[2] * Math.sin(tiltX), normal[1] * Math.sin(tiltX) + normal[2] * Math.cos(tiltX)]
      addFace(points.map(rotate), transformedNormal, color)
    }
  }
  const addWheel = (x, y, z, radius, width, color, capColor) => {
    const segments = 12
    const left = x - width / 2, right = x + width / 2
    for (let i = 0; i < segments; i++) {
      const a = i * Math.PI * 2 / segments, b = (i + 1) * Math.PI * 2 / segments
      const pa = [Math.cos(a), Math.sin(a)], pb = [Math.cos(b), Math.sin(b)]
      const n = [0, Math.cos((a + b) / 2), Math.sin((a + b) / 2)]
      addFace([
        [left, y + pa[0] * radius, z + pa[1] * radius],
        [right, y + pa[0] * radius, z + pa[1] * radius],
        [right, y + pb[0] * radius, z + pb[1] * radius],
        [left, y + pb[0] * radius, z + pb[1] * radius],
      ], n, color)
      const side = x < 0 ? -1 : 1
      const capX = side < 0 ? left - 0.002 : right + 0.002
      const capNormal = [side, 0, 0]
      const centerIndex = positions.length / 3
      positions.push(capX, y, z); normals.push(...capNormal); colors.push(...capColor)
      const edgeStart = positions.length / 3
      const angle = side < 0 ? b : a
      const other = side < 0 ? a : b
      for (const theta of [angle, other]) {
        positions.push(capX, y + Math.cos(theta) * radius * 0.55, z + Math.sin(theta) * radius * 0.55)
        normals.push(...capNormal); colors.push(...capColor)
      }
      if (side < 0) indices.push(centerIndex, edgeStart, edgeStart + 1)
      else indices.push(centerIndex, edgeStart + 1, edgeStart)
    }
  }

  // Pickup: short cab at the front and an open bed behind it.
  if (variant.style === 'pickup') {
    addBox(0, 0.76, 0, 1.98, 0.62, 4.9, paint)
    addBox(0, 1.04, 1.75, 1.9, 0.19, 1.25, paint)
    addBox(0, 1.50, 0.55, 1.84, 0.12, 1.5, paint)
    for (const side of [-1, 1]) {
      addBox(side * 0.88, 1.28, 0.55, 0.1, 0.5, 1.5, paint)
      addBox(side * 0.9, 1.34, 0.6, 0.05, 0.36, 1.0, glass)
      addBox(side * 0.93, 1.1, -1.4, 0.09, 0.5, 2.1, paint)
      addBox(side * 0.65, 0.9, 2.47, 0.3, 0.2, 0.07, headlamp)
      addBox(side * 0.65, 0.87, -2.47, 0.3, 0.2, 0.07, tailLamp)
    }
    addBox(0, 1.30, 1.25, 1.4, 0.5, 0.05, glass, -0.4)
    addBox(0, 1.30, -0.15, 1.4, 0.45, 0.05, glass)
    addBox(0, 1.1, -2.42, 1.9, 0.5, 0.09, paint)
    addBox(0, 0.96, -1.4, 1.74, 0.06, 2.1, trim)
    addBox(0, 0.49, 2.5, 2.05, 0.2, 0.16, steel)
    addBox(0, 0.49, -2.5, 2.05, 0.2, 0.16, steel)
    addBox(0, 0.77, 2.48, 0.72, 0.23, 0.04, trim)
    for (const side of [-1, 1]) for (const axleZ of [-1.55, 1.5]) addWheel(side * 0.94, 0.42, axleZ, 0.42, 0.27, rubber, hub)
    return { positions, normals, colors, indices }
  }
  // Bus: a long box with a continuous window band, a roof panel and big wheels.
  if (variant.style === 'bus') {
    addBox(0, 1.35, 0, 2.5, 1.5, 9.4, paint)
    addBox(0, 2.5, 0, 2.38, 0.8, 9.3, paint)
    addBox(0, 2.93, 0, 2.2, 0.1, 9.0, trim)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) addBox(side * 1.2, 2.5, -3.6 + i * 1.2, 0.07, 0.55, 0.95, glass)
      addBox(side * 1.27, 1.12, 0, 0.05, 0.16, 9.2, trim)
      addBox(side * 1.0, 0.78, 4.78, 0.4, 0.22, 0.07, headlamp)
      addBox(side * 1.0, 0.78, -4.78, 0.4, 0.22, 0.07, tailLamp)
    }
    addBox(0, 2.45, 4.66, 2.2, 0.62, 0.06, glass)
    addBox(0, 2.45, -4.66, 2.2, 0.62, 0.06, glass)
    addBox(0, 0.55, 4.8, 2.6, 0.24, 0.2, steel)
    addBox(0, 0.55, -4.8, 2.6, 0.24, 0.2, steel)
    for (const side of [-1, 1]) for (const axleZ of [-3.1, 3.1]) addWheel(side * 1.12, 0.5, axleZ, 0.5, 0.3, rubber, hub)
    return { positions, normals, colors, indices }
  }

  const isVan = variant.style === 'van'
  const isHatchback = variant.style === 'hatchback'
  const roofY = isVan ? 2.02 : 1.84
  const cabinDepth = isVan ? 2.1 : isHatchback ? 1.95 : 1.62
  const cabinZ = isVan ? -0.03 : -0.08
  const cabinHeight = roofY - 1.06

  // Lower body, front hood, trunk, bumpers and grille.
  addBox(0, 0.76, 0, 1.98, 0.62, 4.55, paint)
  addBox(0, 1.04, 1.37, 1.9, 0.19, 1.45, paint)
  addBox(0, 1.00, -1.62, 1.88, 0.2, 0.92, paint)
  addBox(0, 0.49, 2.31, 2.05, 0.20, 0.16, steel)
  addBox(0, 0.49, -2.31, 2.05, 0.20, 0.16, steel)
  addBox(0, 0.77, 2.285, 0.72, 0.23, 0.04, trim)
  addBox(0, 0.78, -2.285, 0.52, 0.18, 0.04, trim)

  // Roof and window frame pillars, leaving the glass panels visibly open.
  addBox(0, roofY, cabinZ, isVan ? 1.64 : 1.48, 0.16, cabinDepth, paint)
  for (const side of [-1, 1]) {
    const x = side * 0.79
    addBox(x, 1.34, cabinZ, 0.10, 0.48, cabinDepth, paint)
    addBox(side * 0.75, roofY - 0.11, cabinZ, 0.06, 0.08, cabinDepth - 0.12, trim)
    addBox(side * 0.74, 1.41, 0.66, 0.06, 0.60, 0.12, paint, -0.34)
    addBox(side * 0.74, 1.41, -0.83, 0.06, 0.60, 0.12, paint, 0.34)
    if (!isVan) addBox(side * 0.74, 1.40, -0.08, 0.07, 0.58, 0.10, trim)
    addBox(side * 0.96, 1.14, 0.30, 0.09, 0.09, 0.28, trim)
    addBox(side * 0.94, 1.20, 0.34, 0.07, 0.16, 0.16, glass)
  }
  const sideGlassDepth = isVan ? 0.72 : 0.62
  for (const side of [-1, 1]) {
    addBox(side * 0.755, 1.42, 0.30, 0.035, isVan ? 0.60 : 0.48, sideGlassDepth, glass)
    if (!isVan) addBox(side * 0.755, 1.42, -0.40, 0.035, 0.48, 0.56, glass)
  }
  addBox(0, 1.47, 1.04, 1.38, 0.56, 0.045, glass, -0.42)
  addBox(0, 1.43, -1.10, 1.25, 0.48, 0.045, glass, 0.42)

  // Wheels, hub faces, lights, handles and a few restrained post-crash details.
  for (const side of [-1, 1]) for (const axleZ of [-1.45, 1.45]) {
    addWheel(side * 0.94, 0.39, axleZ, 0.37, 0.25, rubber, hub)
  }
  for (const side of [-1, 1]) {
    addBox(side * 0.65, 0.90, 2.30, 0.32, 0.20, 0.07, headlamp)
    addBox(side * 0.65, 0.87, -2.30, 0.34, 0.22, 0.07, tailLamp)
    for (const z of [-0.47, 0.20]) addBox(side * 1.005, 0.97, z, 0.035, 0.06, 0.20, trim)
  }
  // Small random paint patches vary the worn edges without changing the body color.
  const rust = [0.34, 0.20, 0.12]
  for (let i = 0; i < 3; i++) {
    const roll = ((variantIndex + 1) * 31 + (config.seed + i * 17)) % 7
    if (roll < 3) addBox(0.74 * (i % 2 ? -1 : 1), 0.61, -1.78 + i * 0.22, 0.04, 0.16, 0.12, rust)
  }

  return { positions, normals, colors, indices }
}

function makeGlb(variant, variantIndex) {
  const geometry = geometryFor(variant, variantIndex)
  const bounds = [0, 1, 2].map((axis) => {
    const values = geometry.positions.filter((_, i) => i % 3 === axis)
    return [Math.min(...values), Math.max(...values)]
  })
  const pos = toBytes(geometry.positions)
  const norm = toBytes(geometry.normals)
  const color = toBytes(geometry.colors)
  const idx = Buffer.from(new Uint16Array(geometry.indices).buffer)
  const binary = Buffer.concat([align4(pos), align4(norm), align4(color), align4(idx)])
  const views = []
  let offset = 0
  for (const [buffer, target] of [[pos, 34962], [norm, 34962], [color, 34962], [idx, 34963]]) {
    views.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, target })
    offset += align4(buffer).length
  }
  const vertexCount = geometry.positions.length / 3
  const gltf = {
    asset: { version: '2.0', generator: 'p2 procedural car generator' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: `${variant.style} ${variant.name}`, mesh: 0 }],
    meshes: [{ name: `${variant.style} car`, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0, mode: 4 }] }],
    materials: [{ name: `${variant.name} vertex paint`, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.16, roughnessFactor: 0.68 } }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min: bounds.map((b) => b[0]), max: bounds.map((b) => b[1]) },
      { bufferView: 1, componentType: 5126, count: vertexCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: vertexCount, type: 'VEC3' },
      { bufferView: 3, componentType: 5123, count: geometry.indices.length, type: 'SCALAR', min: [0], max: [vertexCount - 1] },
    ],
  }
  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8')
  const json = Buffer.concat([jsonRaw, Buffer.alloc((4 - jsonRaw.length % 4) % 4, 0x20)])
  const jsonLength = json.length
  const bin = align4(binary)
  const totalLength = 12 + 8 + jsonLength + 8 + bin.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLength, 8)
  const jsonHeader = Buffer.alloc(8)
  jsonHeader.writeUInt32LE(jsonLength, 0); jsonHeader.writeUInt32LE(0x4e4f534a, 4)
  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(bin.length, 0); binHeader.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, jsonHeader, json, binHeader, bin])
}

const manifest = { variants: [] }
config.variants.forEach((variant, index) => {
  const file = `${variant.name}.glb`
  writeFileSync(resolve(outputDir, file), makeGlb(variant, index))
  manifest.variants.push({ name: variant.name, file, style: variant.style, paint: variant.paint })
  console.log(`wrote public/models/vehicles/${file}`)
})
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log('wrote public/models/vehicles/manifest.json')
