import { BoxGeometry, BufferAttribute, Color, Group, Mesh, MeshBasicMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Weapon models are built from coloured boxes in skin-pixel units (the character is 32 pixels tall),
// so they sit in the character's hand without any scaling. A weapon is defined with its grip at the
// origin, the barrel or blade pointing along -y and "up" being +z. When the arm is raised to aim, that
// is exactly forward and up.
//
// A part is [x, y, z, sizeX, sizeY, sizeZ, colour].

// Brightness of the six faces (+x -x +y -y +z -z), baked into vertex colours because the models are
// unlit, like the rest of the game. `up` is the axis that counts as the top of the model.
const SHADE = { y: [0.78, 0.78, 1, 0.5, 0.68, 0.68], z: [0.78, 0.78, 0.68, 0.68, 1, 0.5] }

export function shadedBox(sx, sy, sz, colour, x = 0, y = 0, z = 0, up = 'y') {
  const geometry = new BoxGeometry(sx, sy, sz)
  const c = new Color(colour)
  const count = geometry.attributes.position.count
  const colours = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const shade = SHADE[up][Math.floor(i / 4)]
    colours.set([c.r * shade, c.g * shade, c.b * shade], i * 3)
  }
  geometry.setAttribute('color', new BufferAttribute(colours, 3))
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  return geometry.translate(x, y, z)
}

export const WEAPONS = {
  pistol: {
    hold: 0,
    parts: [
      [0, -4, 2.2, 1.8, 9, 2.2, '#3c4046'], // slide
      [0, -2.5, 0.6, 1.6, 6, 1.2, '#2a2d31'], // frame
      [0, 0.8, -1.8, 1.8, 2.6, 4.2, '#25272a'], // grip
      [0, -1, -0.7, 0.6, 2.4, 0.5, '#2a2d31'], // trigger guard
      [0, -8.2, 3.5, 0.6, 0.8, 0.6, '#111111'], // front sight
    ],
  },
  revolver: {
    hold: 0,
    parts: [
      [0, -2, 1, 2, 6, 3, '#8a8f95'], // frame
      [0, -3, 1.8, 2.8, 3, 3.4, '#6f757b'], // cylinder
      [0, -8.5, 2.2, 1.4, 8, 1.4, '#8a8f95'], // barrel
      [0, 1.2, -1.6, 2, 2.8, 4.6, '#6b4423'], // wooden grip
      [0, 0.5, 3.2, 0.8, 1.2, 1.2, '#555555'], // hammer
    ],
  },
  smg: {
    hold: 0,
    parts: [
      [0, -4, 1.5, 2.6, 11, 3, '#4b5560'], // body
      [0, -12.5, 1.8, 1.2, 4, 1.2, '#22262a'], // barrel
      [0, -3, -2.5, 1.6, 2.2, 5.5, '#2b2f33'], // magazine
      [0, 1, -2, 1.8, 2.4, 4.4, '#30343a'], // grip
      [0, 6, 1.2, 1.6, 5, 1.6, '#2b2f33'], // stock
      [0, -7, 3.4, 0.8, 0.8, 0.8, '#111111'], // sight
    ],
  },
  shotgun: {
    hold: 0,
    parts: [
      [0, -10, 2, 1.8, 16, 1.8, '#555b61'], // barrel
      [0, -8, 0.3, 1.6, 12, 1.6, '#444a50'], // magazine tube
      [0, -8, -0.4, 2.6, 4, 2.2, '#6b4a2a'], // pump
      [0, -0.5, 1.4, 2.4, 7, 3.2, '#3b3f44'], // receiver
      [0, 6.5, 0.4, 2, 9, 3.4, '#7a5a3a'], // stock
      [0, 1.5, -1.4, 1.8, 2.4, 3, '#5d4326'], // grip
    ],
  },
  rifle: {
    hold: 0,
    parts: [
      [0, -12, 2.2, 1.4, 20, 1.4, '#3a3f45'], // barrel
      [0, -1, 1.6, 2.2, 10, 2.8, '#7a5230'], // body
      [0, -8, 1.2, 2, 10, 2, '#7a5230'], // forestock
      [0, 7, 0.2, 2, 10, 4, '#7a5230'], // stock
      [0, -3, 4.6, 1.6, 7, 1.6, '#1d2024'], // scope
      [0, -1.5, 3.6, 0.8, 0.8, 1.2, '#1d2024'], // scope mounts
      [0, -5, 3.6, 0.8, 0.8, 1.2, '#1d2024'],
      [1.6, 0, 2, 1.4, 1, 0.8, '#9a9fa4'], // bolt handle
      [0, -1.5, -0.9, 1.6, 3, 1.6, '#2b2f33'], // magazine
    ],
  },
  bat: {
    hold: -0.9,
    parts: [
      [0, -4, 0, 1.6, 8, 1.6, '#d8b078'], // handle
      [0, -2, 0, 1.9, 4, 1.9, '#2a2a2a'], // grip tape
      [0, -12, 0, 2.4, 8, 2.4, '#c9a46a'],
      [0, -19.5, 0, 3.4, 8, 3.4, '#b88e52'], // barrel of the bat
      [0, 1.2, 0, 2.2, 1.4, 2.2, '#c9a46a'], // knob
    ],
  },
  crowbar: {
    hold: -0.9,
    parts: [
      [0, -8, 0, 1.4, 18, 1.4, '#b03a3a'], // shaft
      [0, -1, 0, 1.7, 4, 1.7, '#2a2a2a'], // grip
      [0, -17.5, 1, 1.4, 1.6, 3.2, '#b03a3a'], // hook
      [0, -16.5, 2.6, 1.4, 3, 1.2, '#8a2a2a'], // hook tip
      [0, 1.6, 0.9, 1.4, 2.4, 1.2, '#8a2a2a'], // claw
    ],
  },
  katana: {
    hold: -0.9,
    parts: [
      [0, -1, 0, 1.4, 7, 1.4, '#1b1b1b'], // handle
      [0, -1, 0, 1.7, 5, 1.7, '#3a1a1a'], // wrap
      [0, -5.4, 0, 3.4, 0.8, 3.4, '#c9a23a'], // guard
      [0, -17, 0, 0.7, 23, 1.9, '#dfe6ec'], // blade
      [0, -17, 0.9, 0.5, 23, 0.3, '#ffffff'], // edge
      [0, -29, 0.4, 0.6, 2, 1.3, '#dfe6ec'], // tip
    ],
  },
}

const material = new MeshBasicMaterial({ vertexColors: true })
const geometries = new Map()

// A group holding the weapon, ready to be mounted on the hand. The geometry is shared by every copy.
export function createWeaponModel(id) {
  const spec = WEAPONS[id]
  if (!spec) return null
  if (!geometries.has(id)) {
    geometries.set(id, mergeGeometries(spec.parts.map(([x, y, z, sx, sy, sz, colour]) => shadedBox(sx, sy, sz, colour, x, y, z, 'z'))))
  }
  const group = new Group()
  const mesh = new Mesh(geometries.get(id), material)
  mesh.userData.sharedVehicleAsset = true
  group.add(mesh)
  group.userData.hold = spec.hold
  return group
}

// The inventory picture of an item: the URL of its PNG in public/textures/icon/ (for any item id, not
// only weapons), or null if there is none. Kept under this name because ui.js imports it.
export { itemIcon as weaponIcon } from './icons.js'
