import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  NearestFilter,
  SRGBColorSpace,
  TextureLoader,
} from 'three'
import config from '../configs/player.json'
import { asset } from './assetUrl.js'
import { entityMaterialFor } from '../material/entityMaterial.js'

// Minecraft-style character: head 8x8x8, body 8x12x4, arms and legs 4x12x4 pixels,
// 32 pixels tall in total. It is textured from a 64x32 skin (classic layout), and
// the left arm and leg reuse the right ones, mirrored.
const SKIN_WIDTH = 64
const SKIN_HEIGHT = 32
const PIXEL = config.height / 32 // one skin pixel in world units

export async function loadSkin() {
  const texture = await new TextureLoader().loadAsync(asset(`textures/${config.skin}.png`))
  texture.magFilter = NearestFilter // keep the pixels sharp
  texture.minFilter = NearestFilter
  texture.generateMipmaps = false
  texture.colorSpace = SRGBColorSpace
  return texture
}

// A box of w x h x d pixels whose six faces map to the skin the way Minecraft
// lays them out, starting at skin pixel (u, v). `offset` moves the box centre
// away from its pivot point.
function box(w, h, d, u, v, offset, mirror = false) {
  const [x, y, z] = [w / 2, h / 2, d / 2]
  // Corners go bottom-left, bottom-right, top-right, top-left as seen from outside.
  const faces = [
    { corners: [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], rect: [u + d, v + d, w, h] }, // front
    { corners: [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]], rect: [u + 2 * d + w, v + d, w, h] }, // back
    { corners: [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]], rect: [u, v + d, d, h] }, // right side
    { corners: [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]], rect: [u + d + w, v + d, d, h] }, // left side
    { corners: [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], rect: [u + d, v, w, d] }, // top
    { corners: [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], rect: [u + d + w, v, w, d] }, // bottom
  ]

  const positions = []
  const uvs = []
  const indices = []
  faces.forEach(({ corners, rect: [rx, ry, rw, rh] }, face) => {
    const flip = mirror ? -1 : 1
    for (const [cx, cy, cz] of corners) {
      positions.push(cx * flip + offset[0], cy + offset[1], cz + offset[2])
    }
    const left = rx / SKIN_WIDTH
    const right = (rx + rw) / SKIN_WIDTH
    const top = 1 - ry / SKIN_HEIGHT
    const bottom = 1 - (ry + rh) / SKIN_HEIGHT
    uvs.push(left, bottom, right, bottom, right, top, left, top)
    const b = face * 4
    // Mirroring flips the winding, so reverse the triangles to keep them facing out.
    indices.push(...(mirror ? [b, b + 2, b + 1, b, b + 3, b + 2] : [b, b + 1, b + 2, b, b + 2, b + 3]))
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

// Parts and materials are shared between every character that uses the same skin (the player and all
// the zombies of one type), so a crowd does not multiply geometry or shader programs.
const geometries = new Map()
const cachedBox = (...args) => {
  const key = args.join(',')
  if (!geometries.has(key)) geometries.set(key, box(...args))
  return geometries.get(key)
}
const materialFor = (skin) => entityMaterialFor(skin, [SKIN_WIDTH, SKIN_HEIGHT])

// Returns { root, head, upper, limbs, hand }. hand is a group at the right fist (in skin pixels) to mount a weapon on. upper is the group of head, torso and arms, pivoting at the hips. root stands with its feet at the origin and faces +z.
// limbs = { rightArm, leftArm, rightLeg, leftLeg }, each pivoting at its shoulder or hip.
export function createCharacter(skin) {
  const material = materialFor(skin)
  const root = new Group()
  const model = new Group()
  model.scale.setScalar(PIXEL)
  root.add(model)

  const part = (geometry, pivot, parent = model) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...pivot)
    parent.add(mesh)
    return mesh
  }

  // Head, torso and arms hang from the hips (12 pixels up), so the whole upper body can lean and twist.
  const upper = new Group()
  upper.position.set(0, 12, 0)
  model.add(upper)

  const head = part(cachedBox(8, 8, 8, 0, 0, [0, 4, 0]), [0, 12, 0], upper) // pivots at the neck
  part(cachedBox(8, 12, 4, 16, 16, [0, 0, 0]), [0, 6, 0], upper)
  const rightArm = part(cachedBox(4, 12, 4, 40, 16, [0, -6, 0]), [-6, 12, 0], upper) // pivots at the shoulder
  const leftArm = part(cachedBox(4, 12, 4, 40, 16, [0, -6, 0], true), [6, 12, 0], upper)
  const rightLeg = part(cachedBox(4, 12, 4, 0, 16, [0, -6, 0]), [-2, 12, 0]) // pivots at the hip
  const leftLeg = part(cachedBox(4, 12, 4, 0, 16, [0, -6, 0], true), [2, 12, 0])

  const hand = new Group()
  hand.position.set(0, -11.5, 0)
  rightArm.add(hand)

  return { root, head, upper, hand, limbs: { rightArm, leftArm, rightLeg, leftLeg } }
}
