import { AIR, DIRT, blockShape, faceTile, isCutout, isLiquid, isPlant, isShaped, isTransparent } from './blocks.js'

// Mask values are tile + 1, plus CUTOUT for faces that need the alpha test (and negative for water).
// Faces with different values never merge, so a merged quad is either all cutout or all opaque.
const CUTOUT = 1024

// Minecraft-style stair blocks are an L: a half-height tread with a half-depth back that rises to
// full height. The faces below are written for "stair-up" (tread at x 0..0.5, back at x 0.5..1) and
// mirrored in x for "stair-down". Nothing closes the notch, so the open L profile is what you see.
// The first SIDE_SURFACES run along z (they are merged over a row of identical stairs); the rest
// are the two end caps, which are emitted per block and culled against the next block in the row.
const SIDE_SURFACES = 6
const STAIR_UP = [
  { face: 2, normal: [0, 1, 0], points: [[0, 0.5, 0], [0.5, 0.5, 0], [0.5, 0.5, 1], [0, 0.5, 1]] }, // tread
  { face: 2, normal: [0, 1, 0], points: [[0.5, 1, 0], [1, 1, 0], [1, 1, 1], [0.5, 1, 1]] }, // top of the back
  { face: 3, normal: [0, -1, 0], points: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], neighbour: [0, -1, 0] },
  { face: 1, normal: [-1, 0, 0], points: [[0.5, 0.5, 0], [0.5, 0.5, 1], [0.5, 1, 1], [0.5, 1, 0]] }, // riser
  { face: 1, normal: [-1, 0, 0], points: [[0, 0, 0], [0, 0, 1], [0, 0.5, 1], [0, 0.5, 0]], neighbour: [-1, 0, 0] }, // low end
  { face: 0, normal: [1, 0, 0], points: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], neighbour: [1, 0, 0] }, // back end
  // The two z ends are an L: a full-width lower rectangle plus the raised back.
  { face: 4, normal: [0, 0, -1], points: [[0, 0, 0], [1, 0, 0], [1, 0.5, 0], [0, 0.5, 0]], neighbour: [0, 0, -1] },
  { face: 4, normal: [0, 0, -1], points: [[0.5, 0.5, 0], [1, 0.5, 0], [1, 1, 0], [0.5, 1, 0]], neighbour: [0, 0, -1] },
  { face: 5, normal: [0, 0, 1], points: [[0, 0, 1], [1, 0, 1], [1, 0.5, 1], [0, 0.5, 1]], neighbour: [0, 0, 1] },
  { face: 5, normal: [0, 0, 1], points: [[0.5, 0.5, 1], [1, 0.5, 1], [1, 1, 1], [0.5, 1, 1]], neighbour: [0, 0, 1] },
]
const STAIR_SURFACES = {
  'stair-up': STAIR_UP,
  'stair-down': STAIR_UP.map((surface) => ({
    face: surface.face === 0 ? 1 : surface.face === 1 ? 0 : surface.face,
    normal: [-surface.normal[0], surface.normal[1], surface.normal[2]],
    points: surface.points.map(([px, py, pz]) => [1 - px, py, pz]),
    neighbour: surface.neighbour && [-surface.neighbour[0], surface.neighbour[1], surface.neighbour[2]],
  })),
}

// Besides the mesh, returns two numbers used for occlusion culling:
//   solidTop: every block below this height is opaque across the whole chunk
//             (so it surely blocks the view of anything behind it)
//   maxY:     one above the highest block

// Builds the mesh data for one chunk column (size x height x size).
//
// getBlock(wx, y, wz) must work for any world coordinate, because faces on
// the chunk border need the neighbouring chunk's blocks.
//
// options.faceCulling : skip faces hidden by an opaque neighbour block.
// options.greedy      : merge neighbouring faces of the same texture into one big quad.
//
// Faces are numbered 0..5 = +x, -x, +y, -y, +z, -z (face = axis * 2 + (negative ? 1 : 0)).
// UVs are in "block units": a merged quad of 3x2 blocks has UVs up to (3, 2), and the
// shader repeats the 16x16 tile with fract().
export function meshChunk(getBlock, cx, cz, size, height, options) {
  const dims = [size, height, size]
  const stride = [1, size + 2, (size + 2) * (height + 2)]
  const padded = new Uint8Array((size + 2) * (height + 2) * (size + 2))
  const index = (x, y, z) => x + 1 + (y + 1) * stride[1] + (z + 1) * stride[2]

  for (let z = -1; z <= size; z++) {
    for (let y = -1; y <= height; y++) {
      for (let x = -1; x <= size; x++) {
        // Below the world counts as solid (nobody sees the underside); above it is air.
        padded[index(x, y, z)] = y < 0 ? DIRT : y >= height ? AIR : getBlock(cx * size + x, y, cz * size + z)
      }
    }
  }

  let solidTop = height
  let maxY = 0
  for (let y = 0; y < height; y++) {
    let opaque = true
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const block = padded[index(x, y, z)]
        if (block !== AIR) maxY = y + 1
        if (isTransparent(block)) opaque = false
      }
    }
    if (!opaque && solidTop === height) solidTop = y
  }

  const positions = []
  const uvs = []
  const tiles = []
  const opaqueIndices = []
  const cutoutIndices = []
  const plantIndices = []
  const waterIndices = []
  let quads = 0

  const pos = [0, 0, 0]
  const mask = new Int16Array(Math.max(size, height) * Math.max(size, height))
  const waterTopMask = new Uint8Array(mask.length)

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3
    const v = (d + 2) % 3
    const du = dims[u]
    const dv = dims[v]

    for (let negative = 0; negative < 2; negative++) {
      const face = d * 2 + negative
      const step = negative ? -1 : 1

      for (let slice = 0; slice < dims[d]; slice++) {
        // Fill the mask: tile number + 1 where a face is visible, else 0.
        let n = 0
        for (let j = 0; j < dv; j++) {
          for (let i = 0; i < du; i++, n++) {
            pos[d] = slice
            pos[u] = i
            pos[v] = j
            const block = padded[index(pos[0], pos[1], pos[2])]
            if (block === AIR || isPlant(block) || isShaped(block)) {
              mask[n] = 0
              waterTopMask[n] = 0
              continue
            }
            const waterTop = isLiquid(block) && isTransparent(padded[index(pos[0], pos[1] + 1, pos[2])])
            pos[d] = slice + step
            const neighbour = padded[index(pos[0], pos[1], pos[2])]
            // A face is hidden by an opaque neighbour. Water also hides faces against more
            // water, and a see-through block (leaves) hides faces against its own kind.
            // Plants never hide anything, so faces next to them stay visible.
            const hidden = options.faceCulling && (isLiquid(block)
              ? neighbour === block || !isTransparent(neighbour)
              : !(isTransparent(neighbour) && neighbour !== block))
            const tile = faceTile(block, face)
            // Negative mask values separate water from opaque faces. Water faces
            // also keep top-edge metadata so their exposed surface can be inset.
            mask[n] = hidden ? 0 : (isLiquid(block) ? -(tile + 1) : tile + 1 + (isCutout(block) ? CUTOUT : 0))
            waterTopMask[n] = waterTop ? 1 : 0
          }
        }

        // Turn the mask into quads.
        n = 0
        for (let j = 0; j < dv; j++) {
          for (let i = 0; i < du; ) {
            const value = mask[n]
            if (value === 0) {
              i++
              n++
              continue
            }

            let w = 1
            let h = 1
            const insetTopEdge = waterTopMask[n] === 1
            if (options.greedy) {
              while (i + w < du && mask[n + w] === value && waterTopMask[n + w] === Number(insetTopEdge)) w++
              outer: while (j + h < dv) {
                for (let k = 0; k < w; k++) {
                  const next = n + k + h * du
                  if (mask[next] !== value || waterTopMask[next] !== Number(insetTopEdge)) break outer
                }
                h++
              }
            }

            addQuad(d, u, v, negative, slice, i, j, w, h, (Math.abs(value) % CUTOUT) - 1,
              value < 0, insetTopEdge, options.waterSurfaceInset ?? 0.0625, Math.abs(value) >= CUTOUT)

            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                mask[n + x + y * du] = 0
                waterTopMask[n + x + y * du] = 0
              }
            }
            i += w
            n += w
          }
        }
      }
    }
  }

  function addQuad(d, u, v, negative, slice, i, j, w, h, tile, isWater, insetTopEdge, surfaceInset, cutout) {
    const origin = [0, 0, 0]
    origin[d] = slice + (negative ? 0 : 1)
    origin[u] = i
    origin[v] = j
    const eu = [0, 0, 0]
    const ev = [0, 0, 0]
    eu[u] = w
    ev[v] = h

    // Corner order is counter-clockwise seen from outside the block.
    const corners = negative
      ? [[0, 0], [0, 1], [1, 1], [1, 0]]
      : [[0, 0], [1, 0], [1, 1], [0, 1]]

    const base = positions.length / 3
    const topY = d === 0 ? i + w : d === 2 ? j + h : slice + 1
    for (const [a, b] of corners) {
      const x = cx * size + origin[0] + eu[0] * a + ev[0] * b
      let y = origin[1] + eu[1] * a + ev[1] * b
      if (isWater && insetTopEdge && y === topY) y -= surfaceInset
      positions.push(
        x,
        y,
        cz * size + origin[2] + eu[2] * a + ev[2] * b,
      )
      // Keep textures upright: on x faces the vertical axis is y (= u), so swap.
      uvs.push(d === 0 ? h * b : w * a, d === 0 ? w * a : h * b)
      tiles.push(tile)
    }
    const indices = isWater ? waterIndices : cutout ? cutoutIndices : opaqueIndices
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    if (isWater) indices.push(base, base + 2, base + 1, base, base + 3, base + 2)
    quads++
  }

  // Plants (grass) are two flat quads crossing diagonally through the block. Each quad is emitted
  // once and drawn with a double-sided material (World.plantMaterial), so it is seen from both sides
  // without a second copy. They are not merged, and do not take part in face culling.
  const PLANT_QUADS = [
    [[0, 0], [1, 1]],
    [[0, 1], [1, 0]],
  ]
  for (let y = 0; y < height; y++) {
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const block = padded[index(x, y, z)]
        if (!isPlant(block)) continue
        const tile = faceTile(block, 0)
        for (const [[ax, az], [bx, bz]] of PLANT_QUADS) {
          const base = positions.length / 3
          const wx = cx * size + x
          const wz = cz * size + z
          const corners = [
            [ax, az, 0, 0],
            [bx, bz, 1, 0],
            [bx, bz, 1, 1],
            [ax, az, 0, 1],
          ]
          for (const [px, pz, u, v] of corners) {
            positions.push(wx + px, y + v, wz + pz)
            uvs.push(u, v)
            tiles.push(tile)
          }
          plantIndices.push(base, base + 1, base + 2, base, base + 2, base + 3)
          quads++
        }
      }
    }
  }

  // Is this stair surface visible, or hidden by the block next to it?
  const stairSurfaceShown = (surface, shape, x, y, z) => {
    if (!surface.neighbour) return true
    const [dx, dy, dz] = surface.neighbour
    const neighbour = padded[index(x + dx, y + dy, z + dz)]
    // A full cube hides the face; so does a see-through block that is not itself shaped.
    if (!isTransparent(neighbour) && !isShaped(neighbour)) return false
    const neighbourShape = blockShape(neighbour)
    // Along x, two stairs only cover each other's end where the full-height ends meet at the ridge.
    if (dx !== 0) return !((surface.face === 0 && shape === 'stair-up' && neighbourShape === 'stair-down') ||
      (surface.face === 1 && shape === 'stair-down' && neighbourShape === 'stair-up'))
    return !(dz !== 0 && neighbourShape === shape)
  }

  // Emits one stair surface. len is how many blocks it spans along z (1 for an end cap).
  const emitStairSurface = (block, surface, x, y, z, len) => {
    const points = surface.points.map(([px, py, pz]) => [cx * size + x + px, y + py, cz * size + z + pz * len])
    const order = [...points.keys()]
    const a = points[order[0]], b = points[order[1]], c = points[order[2]]
    const ab = b.map((v, i) => v - a[i]), ac = c.map((v, i) => v - a[i])
    const normal = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]
    if (normal.reduce((sum, v, i) => sum + v * surface.normal[i], 0) < 0) order.reverse()
    const base = positions.length / 3
    for (const indexInFace of order) {
      const point = points[indexInFace]
      positions.push(...point)
      const localX = point[0] - (cx * size + x)
      const localY = point[1] - y
      const localZ = point[2] - (cz * size + z)
      if (surface.face === 0 || surface.face === 1) uvs.push(localZ, localY)
      else if (surface.face === 4 || surface.face === 5) uvs.push(localX, localY)
      else uvs.push(localX, localZ)
      tiles.push(faceTile(block, surface.face))
    }
    for (let i = 1; i < order.length - 1; i++) opaqueIndices.push(base, base + i, base + i + 1)
    quads++
  }

  // A row of identical stairs along z (same block, same visible sides) is meshed as one: each side
  // surface is a single long quad instead of one per block, which is most of a roof's triangles.
  for (let y = 0; y < height; y++) for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) {
    const block = padded[index(x, y, z)]
    if (!isShaped(block)) continue
    const shape = blockShape(block)
    const surfaces = STAIR_SURFACES[shape]
    const sidesAt = (zz) => {
      let mask = 0
      for (let i = 0; i < SIDE_SURFACES; i++) if (stairSurfaceShown(surfaces[i], shape, x, y, zz)) mask |= 1 << i
      return mask
    }
    const mask = sidesAt(z)
    let end = z
    while (end + 1 < size && padded[index(x, y, end + 1)] === block && sidesAt(end + 1) === mask) end++
    for (let i = 0; i < surfaces.length; i++) {
      if (i < SIDE_SURFACES) {
        if (mask & (1 << i)) emitStairSurface(block, surfaces[i], x, y, z, end - z + 1)
      } else {
        for (let zz = z; zz <= end; zz++) if (stairSurfaceShown(surfaces[i], shape, x, y, zz)) emitStairSurface(block, surfaces[i], x, y, zz, 1)
      }
    }
    z = end
  }

  // Split the shared vertex list into one compact set per material (opaque, cutout, plants, water), so each
  // can live in its own batch. A vertex belongs to exactly one quad, so no vertex is in two sets.
  const remap = new Int32Array(positions.length / 3).fill(-1)
  const split = (list) => {
    const outPositions = [], outUvs = [], outTiles = [], outIndices = new Uint32Array(list.length)
    let next = 0
    for (let k = 0; k < list.length; k++) {
      const v = list[k]
      let r = remap[v]
      if (r < 0) {
        r = remap[v] = next++
        outPositions.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2])
        outUvs.push(uvs[2 * v], uvs[2 * v + 1])
        outTiles.push(tiles[v])
      }
      outIndices[k] = r
    }
    return { positions: new Float32Array(outPositions), uvs: new Float32Array(outUvs), tiles: new Float32Array(outTiles), indices: outIndices }
  }
  return {
    // Index 0 = opaque, 1 = cutout (alpha-tested), 2 = plants (alpha-tested, double-sided), 3 = water.
    // Empty sets have no indices.
    parts: [split(opaqueIndices), split(cutoutIndices), split(plantIndices), split(waterIndices)],
    quads,
    solidTop,
    maxY,
  }
}
